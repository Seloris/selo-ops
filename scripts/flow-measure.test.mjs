import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { coveredMs, kindOf, launchWaitOf, measure, periodOf, readTranscript, render, roleOf, rowsOf, worksOf } from './flow-measure.mjs'

const SCRIPT = fileURLToPath(new URL('./flow-measure.mjs', import.meta.url))
// Stands for all that is private: in the fixture's prompts, names, paths, ids, commands and broken files.
const PRIVATE = 'zqprivatezq'
const at = (time) => `2026-01-05T${time}:00.000Z`
const ms = (time) => Date.parse(at(time))
const period = { from: ms('00:00'), to: ms('23:00') }

test('a command: a whole suite, some tests, a wait, or nothing', () => {
  for (const c of [
    'npx vitest run', 'cd api && npx vitest run 2>&1 | tail -5', 'npx vitest run --reporter dot > out.txt', 'npm test', 'npm --prefix web run test', 'npm --prefix web exec -- vitest run',
    'node --test "scripts/*.test.mjs"', 'node plugins/selo-flow/scripts/quiet.mjs --detach npx vitest run', 'node "$Q" "cd api && npx vitest run"', '$Q npx vitest run',
    'dotnet test Shop.UnitTests --no-build', 'env -C src dotnet test', 'cargo test', 'npx vitest run test/a.test.ts && npx vitest run',
  ]) assert.equal(kindOf(c), 'suite', c)
  for (const c of [
    'npx vitest run test/a.test.ts', 'npx vitest run -t "one test"', 'npx vitest run sessions', 'npm test -- test/a.test.ts', 'node --test scripts/a.test.mjs',
    'node --test --test-name-pattern="x" "scripts/*.test.mjs"', 'dotnet test --filter Name~X', 'timeout 60 npx vitest run test/a.test.ts',
  ]) assert.equal(kindOf(c), 'targeted', c)
  for (const c of ['until [ -f done ]; do sleep 5; done', 'sleep 30 && cat out.txt', 'Start-Sleep 5', 'node scripts/quiet.mjs --wait ab12']) assert.equal(kindOf(c), 'poll', c)
  for (const c of ['git status', 'cat test/a.test.ts', 'grep -rn "npx vitest run" docs', "cat > a.md <<'EOF'\nnpx vitest run\nEOF", '']) assert.equal(kindOf(c), null, c)
})

test('spans that overlap count once, inside the window only', () => {
  assert.equal(coveredMs([], 0, 10), 0)
  assert.equal(coveredMs([{ from: 4, to: 6 }, { from: -5, to: 2 }, { from: 1, to: 5 }, { from: 9, to: 20 }], 0, 10), 7)
})

test('a role is printed by its name only when it is one of selo or of Claude Code', () => {
  assert.deepEqual(['selo-flow:reviewer', 'reviewer', 'Explore', PRIVATE, null].map(roleOf), ['reviewer', 'reviewer', 'Explore', 'other', 'other'])
})

test('the wait of a ticket: from its launch to the first session after it', () => {
  const ticket = (...history) => ({ history: history.map(([kind, time]) => ({ kind, at: at(time) })) })
  assert.equal(launchWaitOf(ticket(['created', '08:00'])), null)
  assert.deepEqual(launchWaitOf(ticket(['launched', '08:00'])), { at: ms('08:00'), minutes: null })
  assert.deepEqual(launchWaitOf(ticket(['session', '07:00'], ['launched', '08:00'], ['session', '08:30'], ['session', '09:00'])), { at: ms('08:00'), minutes: 30 })
})

const commit = { sha: 'abc', subject: PRIVATE, at: at('09:50') }
const run = (over) => ({ agentId: null, lane: 'pilot', skill: 'fastlane', request: PRIVATE, phase: 'job-done', since: at('09:00'), updatedAt: at('11:00'), trail: [{ at: at('10:00'), phase: 'job-done' }], recap: { text: PRIVATE, commits: [commit] }, ...over })
const works = (...runs) => worksOf({ runs }).map((w) => [w.kind, w.from, w.to])

test('a work: from its prompt to its first done footer with a commit', () => {
  assert.deepEqual(works(run()), [['fastlane', ms('09:00'), ms('10:00')]])
  // No trail entry after the commit: the run's last write.
  assert.deepEqual(works(run({ trail: [] })), [['fastlane', ms('09:00'), ms('11:00')]])
  assert.deepEqual(works(run({ recap: null, phase: 'turn-ended' })), [['fastlane', ms('09:00'), null]])
  assert.deepEqual(works(run({ lane: 'free', skill: null })), [])
  assert.deepEqual(works(), [])
})

test('a blueprint and its build are one work, a landing none', () => {
  assert.deepEqual(works(run({ lane: 'blueprint', skill: 'blueprint' }), run({ lane: 'build', skill: 'build', since: at('10:10'), trail: [], updatedAt: at('12:00') })), [['blueprint', ms('09:00'), ms('12:00')]])
  // Run by subagents of a pilot.
  assert.deepEqual(works(run({ skill: 'pilot' }), run({ agentId: 'a', lane: 'build', since: at('09:20') })), [['blueprint', ms('09:00'), ms('10:00')]])
  assert.deepEqual(works(run({ skill: 'pilot', request: 'land some-worktree --yes' })), [])
  assert.deepEqual(works(run({ request: 'Land the worktree x on the base branch: …' })), [])
})

test('the period: days are local, the last three by default, nothing for a date that is none', () => {
  assert.deepEqual(periodOf({ since: '2026-01-05', until: '2026-01-07' }), { from: Date.parse('2026-01-05T00:00'), to: Date.parse('2026-01-07T00:00') })
  assert.deepEqual(periodOf({}, 10 * 24 * 3600_000), { from: 7 * 24 * 3600_000, to: 10 * 24 * 3600_000 })
  assert.equal(periodOf({ since: 'yesterday' }), null)
  assert.equal(periodOf({ since: '2026-01-07', until: '2026-01-05' }), null)
})

// ---------- a whole machine, invented ----------

const lines = (...entries) => entries.map((e) => JSON.stringify(e)).join('\n') + '\n'
const user = (time, content) => ({ type: 'user', timestamp: at(time), message: { role: 'user', content } })
const uses = (time, id, name, input = {}, tokens = 0) => ({ type: 'assistant', timestamp: at(time), message: { usage: { input_tokens: tokens, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, content: [{ type: 'text', text: PRIVATE }, { type: 'tool_use', id, name, input }] } })
const result = (time, id) => user(time, [{ type: 'tool_result', tool_use_id: id, content: PRIVATE }])
const wake = (time, ...events) => user(time, `Selo Ops : du nouveau dans tes sessions enfants\n\n${events.join('\n')}\n\nReminder: you are this project's dev agent (« ${PRIVATE} »)`)

function machine(t) {
  const root = mkdtempSync(join(tmpdir(), 'flow-measure-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const ops = join(root, 'selo')
  const projects = join(root, 'projects', PRIVATE)
  mkdirSync(join(ops, 'sessions'), { recursive: true })
  mkdirSync(join(projects, 'work', 'subagents'), { recursive: true })
  const session = (id, runs, over = {}) => writeFileSync(join(ops, 'sessions', `${id}.json`), JSON.stringify({ selo: true, sessionId: `${PRIVATE}-${id}`, root: PRIVATE, startedAt: at('08:00'), writtenAt: at('20:00'), transcriptPath: join(projects, `${id}.jsonl`), runs, ...over }))
  session('work', [run()])
  writeFileSync(join(projects, 'work.jsonl'), lines(
    user('09:00', PRIVATE),
    uses('09:05', 't1', 'Bash', { command: `cd ${PRIVATE} && npx vitest run` }, 30_000), result('09:15', 't1'),
    uses('09:15', 't2', 'Bash', { command: `until grep ${PRIVATE} x; do sleep 5; done` }), result('09:20', 't2'),
    // Never answered: no time, still a suite.
    uses('09:30', 't3', 'Bash', { command: 'npm test' }),
  ) + `{"type":"user","broken ${PRIVATE}`)
  writeFileSync(join(projects, 'work', 'subagents', 'agent-1.jsonl'), lines(user('09:01', PRIVATE), uses('09:10', 's1', 'Bash', { command: `npx vitest run ${PRIVATE}.test.ts` }, 12_000), result('09:18', 's1')))
  writeFileSync(join(projects, 'work', 'subagents', 'agent-1.meta.json'), JSON.stringify({ agentType: PRIVATE, description: PRIVATE }))
  session('dev', [])
  writeFileSync(join(projects, 'dev.jsonl'), lines(
    user('08:00', `6. You are this project's dev agent (« ${PRIVATE} »)`), uses('08:01', 'd1', 'mcp__x__list_children', {}, 40_000), result('08:02', 'd1'),
    wake('09:00', `1. Child ${PRIVATE} · state awaiting-answer`, `   Request: ${PRIVATE}`), uses('09:01', 'd2', 'mcp__x__list_children'), result('09:02', 'd2'),
    wake('10:00', `1. Child ${PRIVATE} · state job-done`), uses('10:01', 'd3', 'mcp__x__launch_child'), result('10:02', 'd3'),
    // The person's own prompt ends the wake.
    wake('11:00', `1. Child ${PRIVATE} · state job-done`), user('11:01', PRIVATE), uses('11:02', 'd4', 'mcp__x__launch_child'),
  ))
  session('gone', [])
  writeFileSync(join(ops, 'sessions', `${PRIVATE}.json`), `{ "${PRIVATE}": `)
  const landing = (id, time, works) => ({ id: `${PRIVATE}-${id}`, projectId: PRIVATE, isLanding: true, title: PRIVATE, createdAt: at(time), landingWorks: works.map((w) => ({ worktree: PRIVATE, sessionId: 'work', commit: null, ...w })) })
  const answers = {
    '/v1/projects': { projects: [{ id: PRIVATE, name: PRIVATE }] },
    [`/v1/projects/${PRIVATE}/tickets`]: { tickets: [{ title: PRIVATE, history: [{ kind: 'launched', at: at('08:00') }, { kind: 'session', at: at('08:45') }] }, { title: PRIVATE, history: [{ kind: 'launched', at: at('09:00') }] }] },
    [`/v1/projects/${PRIVATE}/tickets?status=archived`]: { tickets: [{ title: PRIVATE, history: [{ kind: 'launched', at: at('08:00') }, { kind: 'session', at: at('08:01') }] }] },
    '/v1/sessions': { sessions: [landing('l2', '10:40', [{ step: 'merged', commit: { sha: PRIVATE, subject: PRIVATE, at: at('10:45') } }]), { id: 'work', isLanding: false }] },
    '/v1/sessions/archived': { sessions: [landing('l1', '10:20', [{ step: 'later' }])] },
  }
  return { root, ops, answers, get: async (path) => answers[path] ?? null }
}
const nowOf = (rows) => Object.fromEntries(rows.filter((r) => r.length === 3).map(([label, , now]) => [label.trim(), now]))

test('a machine measured: the figures, and nothing private in them', async (t) => {
  const { ops, get } = machine(t)
  const rows = rowsOf(await measure({ ops, get, period }))
  const now = nowOf(rows)
  const expected = {
    'launches that waited over 10 min': '1 of 3', 'their minutes, in all': '45', 'the longest, min': '45', 'not started yet': '1',
    'finished to its landing session, median min': '40 (1)', 'finished to landed, median min': '45 (1)',
    'landing sessions': '2', 'per work, mean': '2', 'for one work, at most': '2',
    works: '1', 'their minutes': '60', 'suites, targeted tests and polls, min': '15', 'share of the works': '25 %', 'polls alone': '8 %', 'polling calls': '1',
    'full suites per blueprint, median': 'none', 'full suites per fastlane, median': '2 (1)',
    other: '12 k (1)', 'dev agent': '40 k (1)', reviewer: 'none',
    wakes: '3', 'with an action': '1', without: '2', 'wakes for a child that waits': '1', 'without an action': '1', 'dev agents woken': '1',
    'main sessions': '2', subagents: '1', 'files that could not be read': '2',
  }
  // « their minutes » is the launches' then the works'.
  assert.deepEqual(rows.filter((r) => r[0].startsWith('  their minutes')).map((r) => r[2]), ['45', '60'])
  delete expected['their minutes, in all']
  delete expected['their minutes']
  for (const [label, value] of Object.entries(expected)) assert.equal(now[label], value, label)
  assert.ok(!render(rows).includes(PRIVATE))
})

test('nothing in the period: no figure is made up', async (t) => {
  const { ops, get } = machine(t)
  const now = nowOf(rowsOf(await measure({ ops, get, period: { from: ms('21:00'), to: ms('22:00') } })))
  assert.deepEqual([now['launches that waited over 10 min'], now['the longest, min'], now['share of the works'], now['per work, mean']], ['0 of 0', 'none', 'none', 'none'])
})

test('what cannot be read is « not measured »', async (t) => {
  const { ops, get } = machine(t)
  const noApi = nowOf(rowsOf(await measure({ ops, get: async () => null, period })))
  assert.deepEqual([noApi['launches that waited over 10 min'], noApi['landing sessions'], noApi.works], ['not measured', 'not measured', '1'])
  const noExport = nowOf(rowsOf(await measure({ ops: join(ops, 'none'), get, period })))
  assert.deepEqual([noExport.works, noExport.wakes, noExport.reviewer, noExport['launches that waited over 10 min']], ['not measured', 'not measured', 'not measured', '1 of 3'])
  assert.equal(await readTranscript(join(ops, 'none.jsonl')), null)
})

test('the command: figures alone, GETs alone, no argument nor text repeated in an error', async (t) => {
  const { root, ops, answers } = machine(t)
  const methods = new Set()
  let isBroken = false
  const server = createServer((req, res) => {
    methods.add(req.method)
    if (isBroken) return res.end(`{ ${PRIVATE}`)
    res.statusCode = answers[req.url] === undefined ? 404 : 200
    res.end(JSON.stringify(answers[req.url] ?? { title: PRIVATE }))
  })
  await new Promise((done) => server.listen(0, '127.0.0.1', done))
  t.after(() => server.close())
  const start = (...args) => new Promise((done) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], { env: { ...process.env, CLAUDE_CONFIG_DIR: root, SELO_OPS_DIR: ops, SELO_OPS_URL: `http://127.0.0.1:${server.address().port}` } })
    let output = ''
    child.stdout.on('data', (d) => (output += d))
    child.stderr.on('data', (d) => (output += d))
    child.on('close', (code) => done({ code, output }))
  })
  const days = ['--since', '2026-01-04', '--until', '2026-01-07']
  const read = await start(...days)
  assert.equal(read.code, 0)
  assert.match(read.output, /launches that waited over 10 min +12 of 43 +1 of 3/)
  assert.deepEqual([...methods], ['GET'])
  isBroken = true
  const broken = await start(...days)
  assert.equal(broken.code, 0)
  assert.match(broken.output, /not measured/)
  // A shape no reader expects.
  writeFileSync(join(ops, 'sessions', 'odd.json'), JSON.stringify({ selo: true, startedAt: at('08:00'), writtenAt: at('20:00'), transcriptPath: join(root, 'projects', PRIVATE, 'work.jsonl'), runs: [null, PRIVATE] }))
  const odd = await start(...days)
  assert.equal(odd.code, 1)
  const refused = [await start('--since', PRIVATE), await start(`--${PRIVATE}`), await start(PRIVATE)]
  assert.deepEqual(refused.map((r) => r.code), [2, 2, 2])
  for (const { output } of [read, broken, odd, ...refused]) assert.ok(!output.includes(PRIVATE))
})

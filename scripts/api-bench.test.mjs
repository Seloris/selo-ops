import '../plugins/selo-flow/tests/long-temp.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { isReadingGit } from './api-bench-guard.mjs'
import { pollsOf, statsOf, sweepDead } from './api-bench.mjs'

test('only git reading passes the guard', () => {
  const passed = [['log', '-1'], ['-c', 'core.fsmonitor=false', '--no-pager', 'diff', 'a', 'b'], ['worktree', 'list', '--porcelain'], ['status', '--porcelain']]
  const refused = [['worktree', 'remove', 'x'], ['commit', '-m', 'x'], ['-C', 'x', 'push'], ['update-ref', 'x'], ['add', '-N', 'x'], ['--exec-path=x', 'log'], ['diff', '--output=x'], []]
  for (const args of passed) assert.equal(isReadingGit('git', args), true, args.join(' '))
  for (const args of refused) assert.equal(isReadingGit('git', args), false, args.join(' '))
  assert.equal(isReadingGit('C:\\Program Files\\Git\\cmd\\git.exe', ['log']), true)
  assert.equal(isReadingGit('claude', ['log']), false)
})

// The API's own start: the same flags, the guard loaded first.
test('under the guard a program, a connection, a kill and a write outside the folder all fail, git reading does not', () => {
  const dir = mkdtempSync(join(tmpdir(), 'api-bench-test-'))
  const inside = join(dir, 'in')
  mkdirSync(inside)
  const script = join(inside, 'probe.mjs')
  writeFileSync(script, `
    import { execFile, spawnSync } from 'node:child_process'
    import { writeFileSync } from 'node:fs'
    import { connect } from 'node:net'
    import { promisify } from 'node:util'
    const run = promisify(execFile)
    const codeOf = async (act) => { try { await act(); return 'ok' } catch (e) { return e.code ?? e.message } }
    console.log(JSON.stringify([
      await codeOf(() => run(process.execPath, ['--version'])),
      await codeOf(() => spawnSync('git', ['--version'])),
      await codeOf(() => run('git', ['push'])),
      await codeOf(() => run('git', ['rev-parse', '--git-path', 'x'], { cwd: ${JSON.stringify(process.cwd())} })),
      await codeOf(() => new Promise((done, fail) => connect(59999, '127.0.0.1').on('connect', done).on('error', (e) => fail(new Error(e.message))))),
      await codeOf(() => fetch('http://127.0.0.1:59999').catch((e) => { throw new Error(e.cause.message) })),
      await codeOf(() => process.kill(process.pid, 'SIGTERM')),
      await codeOf(() => process.kill(process.pid, 0)),
      await codeOf(() => writeFileSync(${JSON.stringify(join(dir, 'out.txt'))}, '')),
      await codeOf(() => writeFileSync(${JSON.stringify(join(inside, 'in.txt'))}, '')),
    ]))
  `)
  const flags = ['--permission', '--allow-fs-read=*', `--allow-fs-write=${inside}`, '--allow-child-process', '--allow-net', '--import', new URL('api-bench-guard.mjs', import.meta.url).href]
  const { stdout, stderr } = spawnSync(process.execPath, [...flags, script], { env: { ...process.env, API_BENCH_GUARD: '1' }, encoding: 'utf8' })
  const isWritten = existsSync(join(dir, 'out.txt'))
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  assert.deepEqual(JSON.parse(stdout || JSON.stringify(stderr)), ['ENOENT', 'refused by api-bench', 'ENOENT', 'ok', 'refused by api-bench', 'refused by api-bench', 'EPERM', 'ok', 'ERR_ACCESS_DENIED', 'ok'])
  assert.equal(isWritten, false)
})

test('the median, the 90th centile and the largest of the waits', () => {
  assert.deepEqual(statsOf([10, 1, 2, 3, 4, 5, 6, 7, 8, 9]), { median: 6, p90: 10, max: 10 })
  assert.deepEqual(statsOf([4.6]), { median: 5, p90: 5, max: 5 })
})

test('the polls of a page name its project and its session', () => {
  const polls = pollsOf('session', { project: 'C:/a b', session: 's1', from: 12 })
  assert.equal(polls.length, 13)
  assert.ok(polls.includes('/v1/sessions/s1/conversation?from=12'))
  assert.ok(pollsOf('dashboard', { project: 'C:/a b', session: 's1', from: 0 }).includes('/v1/projects/C%3A%2Fa%20b/landings'))
})

test("the copies killed benches left are removed, never through their link to the packages; a live bench's stays", () => {
  const dir = mkdtempSync(join(tmpdir(), 'bench-sweep-'))
  const packages = join(dir, 'packages')
  mkdirSync(packages)
  writeFileSync(join(packages, 'a.js'), '')
  const { pid: deadPid } = spawnSync(process.execPath, ['--version'])
  const old = new Date(Date.now() - 25 * 3600_000)
  const lay = (name, pid, at) => {
    mkdirSync(join(dir, name, 'app-0', 'api'), { recursive: true })
    symlinkSync(packages, join(dir, name, 'app-0', 'api', 'node_modules'), 'junction')
    if (pid) writeFileSync(join(dir, name, 'pid'), String(pid))
    if (at) utimesSync(join(dir, name), at, at)
  }
  lay('api-bench-dead01', deadPid)
  lay('api-bench-live01', process.pid)
  lay('api-bench-reused', process.pid, old)
  lay('api-bench-nopid1')
  lay('api-bench-nopid2', null, old)
  lay('api-bench-test-abc123', null, old)
  const failures = sweepDead(dir)
  const left = readdirSync(dir).sort()
  const isWhole = existsSync(join(packages, 'a.js'))
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  assert.deepEqual(failures, [])
  assert.deepEqual(left, ['api-bench-live01', 'api-bench-nopid1', 'api-bench-test-abc123', 'packages'])
  assert.equal(isWhole, true)
})

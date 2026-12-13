import { test } from 'node:test'
import assert from 'node:assert/strict'
import { contextOf, medianOf, middleHalfOf, outcomeOf, rateOf, renderHtml, rulePathsOf, spansOf, staleOf, summaryOf, textSizeOf, upperBoundOf } from './prompt-measure.mjs'

const known = {
  files: ['api/src/app.ts', 'web/src/main.tsx', 'plugins/selo-flow/reference/rules.md'],
  isGitIgnored: (p) => p === 'api/dist',
  skills: ['build', 'run', 'try', 'drizzle-migrations'],
  components: ['api', 'web'],
  npmScripts: ['app:demo', 'build'],
  ignored: [{ ref: 'origin/main', reason: 'a branch' }],
}
const refs = (text) => staleOf(text, known).map((s) => s.ref)

test('a path is stale when no tracked, plugin nor git-ignored path ends with it', () => {
  assert.deepEqual(refs('`app.ts`, `src/app.ts`, `api/src/`, `./web/src/main.tsx`, `reference/rules.md`, `api/dist`'), [])
  assert.deepEqual(refs('`gone.ts` and `src/gone/`, not `pp.ts`'), ['gone.ts', 'src/gone/', 'pp.ts'])
})

test('what is no path is left alone: a route, a placeholder, a glob, a dotted name, an ignored ref', () => {
  assert.deepEqual(refs('`/v1/sessions`, `src/{x}.ts`, `src/**`, `z.toJSONSchema`, `origin/main`, gone.ts'), [])
})

test('a fenced block holds no reference, a line number counts it', () => {
  assert.deepEqual(staleOf('```\n`gone.ts`\n```\n`gone.ts`', known).map((s) => s.line), [4])
  assert.deepEqual(spansOf('``a `b` c`` and `d`').map((s) => s.ref), ['a `b` c', 'd'])
})

test('a skill, the run command and an npm script', () => {
  assert.deepEqual(refs('`/selo-flow:build {file}`, the `try` skill, the `drizzle-migrations` skill, `npm run app:demo`'), [])
  assert.deepEqual(refs('/selo-flow:ship it, the `gone` skill, `npm run nope`'), ['/selo-flow:ship', 'gone', 'npm run nope'])
  assert.deepEqual(refs('`/selo-flow:run`, `/selo-flow:run api demo`, `/selo-flow:run all`, `/selo-flow:run --stop`, `/selo-flow:run {component}`'), [])
  assert.deepEqual(refs('`/selo-flow:run — demo`, `/selo-flow:run mobile`'), ['/selo-flow:run — demo', '/selo-flow:run mobile'])
})

test('median, rate and bound', () => {
  assert.equal(medianOf([]), null)
  assert.equal(medianOf([3, null, 1]), 2)
  assert.equal(medianOf([5, 1, 3]), 3)
  assert.equal(middleHalfOf([null]), null)
  assert.deepEqual(middleHalfOf([4, 1, null, 3, 2]), [1.75, 3.25])
  assert.deepEqual(rateOf([{ outcome: 'ok' }, { outcome: 'unreadable' }, { outcome: 'failed' }, { outcome: 'failed' }]), { total: 4, ok: 1, unreadable: 1, failed: 2 })
  assert.ok(Math.abs(upperBoundOf(24) - 0.117) < 0.001)
})

test('a run: no result reads unreadable only when the CLI succeeded', () => {
  const raw = (over = {}) => ({ exitCode: 0, stdout: JSON.stringify({ is_error: false, result: 'x', duration_ms: 12, modelUsage: { h: { inputTokens: 1, cacheReadInputTokens: 2, outputTokens: 3 } }, ...over }) })
  assert.deepEqual(outcomeOf(raw(), 'bug'), { outcome: 'ok', result: 'bug', detail: null, durationMs: 12, tokens: { input: 3, output: 3 }, models: ['h'] })
  assert.equal(outcomeOf(raw(), null).outcome, 'unreadable')
  assert.equal(outcomeOf(raw({ is_error: true }), null).outcome, 'failed')
  assert.equal(outcomeOf({ ...raw(), exitCode: 1 }, null).outcome, 'failed')
  const cut = outcomeOf({ exitCode: null, stdout: '' }, null)
  assert.deepEqual([cut.outcome, cut.durationMs, cut.tokens], ['failed', null, null])
  assert.deepEqual([outcomeOf(raw({ duration_ms: undefined, modelUsage: undefined }), 'S').durationMs, outcomeOf(raw({ modelUsage: {} }), 'S').tokens], [null, null])
})

test('a rule with no paths is always loaded, one whose paths match the component is conditional', () => {
  const file = (path, text) => ({ path, text, ...textSizeOf(text) })
  const files = [
    file('CLAUDE.md', 'root'),
    file('api/CLAUDE.md', 'api'),
    file('web/CLAUDE.md', 'web'),
    file('.claude/rules/memory.md', '# Memory'),
    file('.claude/rules/api/a.md', '---\r\npaths:\r\n  - "api/src/**"\r\n---\r\n'),
    file('.claude/rules/v.md', '---\npaths:\n  - "VERSION"\n---\n'),
  ]
  const context = contextOf(files, 'api', ['api/src/app.ts', 'VERSION'])
  assert.deepEqual(context.loaded.files, ['CLAUDE.md', 'api/CLAUDE.md', '.claude/rules/memory.md'])
  assert.deepEqual(context.conditional.files, ['.claude/rules/api/a.md'])
  assert.equal(context.loaded.characters, 15)
  assert.equal(rulePathsOf('# No front matter\npaths:\n'), null)
  assert.throws(() => rulePathsOf('---\npaths: "x"\n---\n'), /paths/)
})

test('CRLF counts as LF, tokens round up', () => {
  assert.deepEqual(textSizeOf('ab\r\ncd'), { characters: 5, tokens: 2 })
})

const report = (phase, over = {}) => {
  const size = { characters: 4000, tokens: 1000 }
  const run = { itemId: '<b>n1', round: 1, outcome: 'unreadable', result: null, detail: 'out & "shape"', durationMs: null, tokens: null, models: [] }
  const context = { loaded: { files: ['CLAUDE.md'], ...size }, conditional: { files: [], characters: 0, tokens: 0 } }
  const runs = { intake: [run], estimate: [{ ...run, outcome: 'ok', durationMs: 1500, tokens: { input: 10, output: 5 } }] }
  return {
    phase,
    date: '2026-12-12',
    commit: 'abc',
    modified: [],
    versions: { cli: '1', plugin: '2', node: '3' },
    timeouts: { intake: 20000, estimate: 60000 },
    files: [{ path: 'CLAUDE.md', ...size }],
    context: { api: context, web: context },
    prompts: { orchestrator: size, devAgent: size },
    tools: { list: [{ name: 'land', isDevAgentOnly: true, description: 10, inputSchema: 20, ...size }], orchestrator: size, devAgent: size },
    stale: [{ source: 'x.md', line: 1, ref: '<script>', reason: 'r' }],
    ignored: [],
    ...over,
    runs,
    summary: { intake: summaryOf(runs.intake), estimate: summaryOf(runs.estimate) },
  }
}

test('the page escapes every value and has no script', () => {
  const html = renderHtml(report('before'), null)
  assert.match(html, /^<!doctype html>\n<html lang="fr">/)
  assert.ok(!html.includes('<script>') && !html.includes('<b>n1'))
  assert.match(html, /&lt;script&gt;/)
  assert.match(html, /out &amp; &quot;shape&quot;/)
  assert.match(html, /non mesuré/)
  const meta = /<title>[^<]+<\/title>\n<meta name="claude:search" content="([^"]+)">/.exec(html)
  assert.ok(meta && meta[1].length < 600)
})

test('« Avant » alone has no « Après » nor « Écart » column, both reports have them', () => {
  assert.doesNotMatch(renderHtml(report('before'), null), /<th[^>]*>(Après|Écart)/)
  const both = renderHtml(report('before'), report('after', { context: report('x').context, prompts: { orchestrator: { characters: 2000, tokens: 500 }, devAgent: { characters: 4000, tokens: 1000 } } }))
  assert.match(both, /<th[^>]*>Après/)
  assert.match(both, /<th[^>]*>Écart/)
  assert.match(both, /−50\s%/)
  assert.match(both, /<h2>Corrigé à la lecture/)
  assert.match(both, /Tickets, durée : non mesuré/)
  assert.match(both, /Estimations, durée : médiane 1,5\s+s avant, 1,5\s+s après ; dans la dispersion .* en hausse sur 0 texte sur 1/)
  assert.doesNotMatch(renderHtml(report('before'), null), /Corrigé à la lecture|dispersion/)
  assert.doesNotMatch(both, /https?:\/\//)
})

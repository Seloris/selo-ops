import '../plugins/selo-flow/tests/long-temp.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { nextVersion, foldChangelog, parseFragment, localDate } from './bump-version.mjs'

const log = (h) => `# Changelog\n\nIntro.\n\n## 0.5 — 2026-11-18\n\n- a\n\n${h}\n\n- b\n\n## 0.3 — 2026-11-18\n`
const plain = '# Changelog\n\nIntro.\n\n## 0.5 — 2026-11-18\n\n- Fixed — old.\n'
const frag = (name, text) => ({ name, entries: parseFragment(name, text) })

test('the default date is the local day, not the UTC one', () => {
  // 00:30 local on Dec 11: toISOString gives Dec 10 east of UTC.
  assert.equal(localDate(new Date(2026, 11, 11, 0, 30)), '2026-12-11')
  assert.equal(localDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05')
})

test('minor, major, 0.9 -> 0.10', () => {
  assert.equal(nextVersion('0.4\n', 'minor'), '0.5')
  assert.equal(nextVersion('0.3', 'major'), '1.0')
  assert.equal(nextVersion('0.9', 'minor'), '0.10')
})

test('fragment folded under a new heading above the newest one', () => {
  const out = foldChangelog(plain, '0.6', '2026-11-20', [frag('w.md', '- Added — new.\n')])
  assert.equal(out, '# Changelog\n\nIntro.\n\n## 0.6 — 2026-11-20\n\n- Added — new.\n\n## 0.5 — 2026-11-18\n\n- Fixed — old.\n')
})

test('fragments by name, then file order, first under an existing next heading', () => {
  const fs = [frag('a.md', '- Added — one.\n\n- Fixed — two.\n'), frag('b.md', '- Changed — three.\n')]
  const out = foldChangelog(log('## 0.6 — 2026-11-18'), '0.6', '2026-11-20', fs)
  assert.match(out, /## 0\.6 — 2026-11-18\n\n- Added — one\.\n- Fixed — two\.\n- Changed — three\.\n- b\n/)
})

test('malformed fragment refused', () => {
  assert.throws(() => parseFragment('w.md', '- Added — ok.\nnot an entry\n'), /w\.md/)
  assert.throws(() => parseFragment('w.md', '\n\n'), /no entry/)
  assert.throws(() => parseFragment('w.md', '- Removed — x.\n'), /w\.md/)
  assert.throws(() => parseFragment('w.md', '- Supprimé — x.\n'), /w\.md/)
  assert.throws(() => parseFragment('w.md', '- Ajoute — x.\n'), /w\.md/)
})

test('fragment kinds in French and in English', () => {
  const text = '- Ajouté — un.\n- Modifié — deux.\n- Corrigé — trois.\n- Added — four.\n- Changed — five.\n- Fixed — six.\n'
  assert.equal(parseFragment('w.md', text).length, 6)
})

test('a decomposed accent reads like a precomposed one', () => {
  assert.equal(parseFragment('w.md', '- Corrigé — un.\n'.normalize('NFD')).length, 1)
})

test('no fragment and no heading: no bump', () => {
  assert.equal(foldChangelog(plain, '0.6', '2026-11-20', []), null)
})

test('Unreleased still dated, an already dated heading passes unchanged', () => {
  const out = foldChangelog(log('## Unreleased'), '0.6', '2026-11-19', [])
  assert.match(out, /## 0\.6 — 2026-11-19/)
  assert.doesNotMatch(out, /Unreleased/)
  const text = log('## 0.6 — 2026-11-18')
  assert.equal(foldChangelog(text, '0.6', '2026-11-19', []), text)
})

test('refuses a second Unreleased', () => {
  assert.throws(() => foldChangelog(`${log('## Unreleased')}\n## Unreleased\n`, '0.6', 'd', []), /still has/)
})

// The CLI on a scratch repository: VERSION read on refs/heads/main, fragment deleted, nothing written on a refusal.
function repo(fragment) {
  const dir = mkdtempSync(join(tmpdir(), 'bump-'))
  const git = (...a) => execFileSync('git', a, { cwd: dir, stdio: 'pipe' })
  git('init', '-q', '-b', 'main')
  writeFileSync(join(dir, 'VERSION'), '0.5\n')
  git('add', 'VERSION')
  git('-c', 'user.name=t', '-c', 'user.email=t@t', 'commit', '-q', '-m', 'v')
  mkdirSync(join(dir, 'scripts'))
  copyFileSync(fileURLToPath(new URL('bump-version.mjs', import.meta.url)), join(dir, 'scripts/bump-version.mjs'))
  mkdirSync(join(dir, '.planning/changelog.d'), { recursive: true })
  writeFileSync(join(dir, '.planning/changelog.md'), plain)
  if (fragment !== undefined) writeFileSync(join(dir, '.planning/changelog.d/w.md'), fragment)
  const run = (...a) => spawnSync('node', ['scripts/bump-version.mjs', ...a, '--date', '2026-11-20'], { cwd: dir, encoding: 'utf8' })
  const read = (f) => readFileSync(join(dir, f), 'utf8')
  return { dir, run, read, done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('cli: minor by default, fragment removed, VERSION written', () => {
  const r = repo('- Added — new.\n')
  try {
    assert.equal(r.run().status, 0)
    assert.equal(r.read('VERSION'), '0.6\n')
    assert.match(r.read('.planning/changelog.md'), /## 0\.6 — 2026-11-20\n\n- Added — new\./)
    assert.equal(existsSync(join(r.dir, '.planning/changelog.d/w.md')), false)
  } finally { r.done() }
})

test('cli: --entry prints the entries folded after the summary', () => {
  const r = repo('- Ajouté — un.\n\n- Corrigé — deux.\n')
  try {
    const res = r.run('--entry')
    assert.equal(res.status, 0)
    assert.equal(res.stdout, '0.5 -> 0.6 (folded w.md)\n- Ajouté — un.\n- Corrigé — deux.\n')
  } finally { r.done() }
})

test('cli: major only when asked', () => {
  const r = repo('- Added — new.\n')
  try {
    assert.equal(r.run('major').status, 0)
    assert.equal(r.read('VERSION'), '1.0\n')
    assert.match(r.read('.planning/changelog.md'), /## 1\.0 — 2026-11-20/)
  } finally { r.done() }
})

test('cli: malformed fragment exits 1, nothing written', () => {
  const r = repo('oops\n')
  try {
    assert.equal(r.run().status, 1)
    assert.equal(r.read('VERSION'), '0.5\n')
    assert.equal(r.read('.planning/changelog.md'), plain)
    assert.equal(existsSync(join(r.dir, '.planning/changelog.d/w.md')), true)
  } finally { r.done() }
})

test('cli: no fragment, no heading: exit 0, nothing written', () => {
  const r = repo()
  try {
    const res = r.run()
    assert.equal(res.status, 0)
    assert.match(res.stdout, /no changelog entry: no bump/)
    assert.equal(r.read('VERSION'), '0.5\n')
    assert.equal(r.read('.planning/changelog.md'), plain)
  } finally { r.done() }
})

// core.autocrlf checkouts hold changelog.md in CRLF.
const crlf = (t) => t.replace(/\n/g, '\r\n')

test('CRLF: an existing next heading, no fragment, still bumps', () => {
  const out = foldChangelog(crlf(log('## 0.6 — 2026-11-18')), '0.6', '2026-11-20', [])
  assert.equal(out, log('## 0.6 — 2026-11-18'))
})

test('CRLF: Unreleased with a fragment gives exactly one next heading', () => {
  const out = foldChangelog(crlf(log('## Unreleased')), '0.6', '2026-11-20', [frag('w.md', '- Added — new.\r\n')])
  assert.equal(out.match(/^## 0\.6 — /gm).length, 1)
  assert.match(out, /## 0\.6 — 2026-11-20\n\n- Added — new\.\n- b\n/)
  assert.doesNotMatch(out, /\r/)
})

test('cli: an unknown option is refused, nothing written', () => {
  const r = repo('- Added — new.\n')
  try {
    const res = r.run('--dry-run', 'major')
    assert.equal(res.status, 1)
    assert.match(res.stderr, /unknown option "--dry-run"/)
    assert.equal(r.read('VERSION'), '0.5\n')
  } finally { r.done() }
})

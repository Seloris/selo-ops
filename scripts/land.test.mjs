import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const plain = '# Changelog\n\nIntro.\n\n## 0.5 — 2026-11-18\n\n- Corrigé — ancien.\n'
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }

// A scratch main checkout with VERSION, changelog.md, the two scripts and a rebuild-dist.mjs that only leaves a mark.
function repo() {
  const dir = mkdtempSync(join(tmpdir(), 'land-'))
  const git = (...a) => execFileSync('git', a, { cwd: dir, env, encoding: 'utf8', stdio: 'pipe' })
  const write = (f, text) => {
    mkdirSync(join(dir, f, '..'), { recursive: true })
    writeFileSync(join(dir, f), text)
  }
  git('init', '-q', '-b', 'main')
  write('VERSION', '0.5\n')
  write('.planning/changelog.md', plain)
  for (const f of ['land.mjs', 'bump-version.mjs']) write(`scripts/${f}`, readFileSync(fileURLToPath(new URL(f, import.meta.url))))
  write('scripts/rebuild-dist.mjs', "import { writeFileSync } from 'node:fs'\nwriteFileSync('.claude/local/rebuilt', '')\n")
  git('add', '.')
  git('commit', '-q', '-m', 'init')
  // A worktree's landing commit: its fragment travels with it (`changelog: fragments-keep`).
  const landing = (files) => {
    for (const [f, text] of Object.entries(files)) write(f, text)
    git('add', ...Object.keys(files))
    git('commit', '-q', '-m', 'feat(x): landed')
  }
  const run = (...a) => spawnSync('node', ['scripts/land.mjs', ...a], { cwd: dir, env, encoding: 'utf8' })
  const has = (f) => existsSync(join(dir, f))
  const read = (f) => readFileSync(join(dir, f), 'utf8')
  return { dir, git, write, landing, run, has, read, done: () => rmSync(dir, { recursive: true, force: true }) }
}

test('before holds the rebuild; after bumps, commits the release with the fragment, prints the entry, lifts the hold', () => {
  const r = repo()
  try {
    assert.equal(r.run('before').status, 0)
    assert.equal(r.has('.claude/local/rebuild.hold'), true)
    r.landing({ '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n', 'a.txt': 'a\n' })
    r.write('.claude/local/rebuild.pending', '')
    const res = r.run('after')
    assert.equal(res.status, 0, res.stderr)
    assert.match(res.stdout, /^Changelog: - Ajouté — nouveau\.$/m)
    assert.equal(r.git('log', '-1', '--format=%s%n%b').trim(), 'chore(release): 0.6\nVersion: 0.6')
    assert.equal(r.git('show', 'HEAD:VERSION'), '0.6\n')
    assert.match(r.git('show', 'HEAD:.planning/changelog.md'), /## 0\.6 — \d{4}-\d\d-\d\d\n\n- Ajouté — nouveau\./)
    assert.equal(r.git('ls-tree', '-r', '--name-only', 'HEAD', '.planning/changelog.d'), '')
    assert.equal(r.git('status', '--porcelain', '--', 'VERSION', '.planning'), '')
    assert.equal(r.has('.claude/local/rebuild.hold'), false)
    assert.equal(r.has('.claude/local/rebuilt'), true)
  } finally { r.done() }
})

test('major only when asked', () => {
  const r = repo()
  try {
    r.run('before')
    r.landing({ '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    assert.equal(r.run('after', 'major').status, 0)
    assert.equal(r.git('show', 'HEAD:VERSION'), '1.0\n')
  } finally { r.done() }
})

test('a landed worktree that changed VERSION itself: no bump, the hold lifted', () => {
  const r = repo()
  try {
    r.run('before')
    r.landing({ VERSION: '2.0\n', '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    const res = r.run('after')
    assert.equal(res.status, 0)
    assert.match(res.stdout, /no bump/)
    assert.equal(r.git('log', '-1', '--format=%s').trim(), 'feat(x): landed')
    assert.equal(r.has('.claude/local/rebuild.hold'), false)
  } finally { r.done() }
})

test('nothing with an entry landed: no release commit', () => {
  const r = repo()
  try {
    r.run('before')
    r.landing({ 'a.txt': 'a\n' })
    const res = r.run('after')
    assert.equal(res.status, 0)
    assert.match(res.stdout, /no changelog entry: no bump/)
    assert.equal(r.git('log', '-1', '--format=%s').trim(), 'feat(x): landed')
  } finally { r.done() }
})

test('a dirty changelog.md stops the bump, named; the hold lifted and the pending rebuild run all the same', () => {
  const r = repo()
  try {
    r.run('before')
    r.landing({ '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    r.write('.planning/changelog.md', `${plain}- Corrigé — d'une autre session.\n`)
    r.write('.claude/local/rebuild.pending', '')
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.match(res.stderr, /\.planning\/changelog\.md/)
    assert.equal(r.git('show', 'HEAD:VERSION'), '0.5\n')
    assert.equal(r.has('.planning/changelog.d/w.md'), true)
    assert.equal(r.has('.claude/local/rebuild.hold'), false)
    assert.equal(r.has('.claude/local/rebuilt'), true)
  } finally { r.done() }
})

test('after without before: refused, nothing written', () => {
  const r = repo()
  try {
    r.landing({ '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.match(res.stderr, /land\.mjs before/)
    assert.equal(r.git('show', 'HEAD:VERSION'), '0.5\n')
  } finally { r.done() }
})

const clean = (r) => r.git('status', '--porcelain', '--', 'VERSION', '.planning')

test('a malformed fragment landed: exit 1 naming it, nothing written, the fragment kept, the hold lifted', () => {
  const r = repo()
  try {
    r.run('before')
    r.landing({ '.planning/changelog.d/w.md': '- Supprimé — retiré.\n' })
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.match(res.stderr, /w\.md/)
    assert.equal(clean(r), '')
    assert.equal(r.has('.planning/changelog.d/w.md'), true)
    assert.equal(r.has('.claude/local/rebuild.hold'), false)
  } finally { r.done() }
})

test('after off main: refused, nothing written, the hold lifted', () => {
  const r = repo()
  try {
    r.run('before')
    r.landing({ '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    r.git('checkout', '-q', '-b', 'other')
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.match(res.stderr, /checkout of main, not other/)
    assert.equal(clean(r), '')
    assert.equal(r.has('.claude/local/rebuild.hold'), false)
  } finally { r.done() }
})

test('an untracked or a staged fragment is refused, named, nothing folded', () => {
  for (const isStaged of [false, true]) {
    const r = repo()
    try {
      r.run('before')
      r.write('.planning/changelog.d/stray.md', '- Ajouté — égaré.\n')
      if (isStaged) r.git('add', '.planning/changelog.d/stray.md')
      const res = r.run('after')
      assert.equal(res.status, 1)
      assert.match(res.stderr, /changelog\.d\/(stray\.md)?/)
      assert.equal(r.has('.planning/changelog.d/stray.md'), true)
      assert.equal(r.read('VERSION'), '0.5\n')
    } finally { r.done() }
  }
})

test('a failed release commit puts VERSION, changelog.md and the fragments back to HEAD', () => {
  const r = repo()
  try {
    r.run('before')
    r.landing({ '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    r.write('.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n')
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.equal(clean(r), '')
    assert.equal(r.has('.planning/changelog.d/w.md'), true)
    assert.equal(r.git('log', '-1', '--format=%s').trim(), 'feat(x): landed')
    assert.equal(r.has('.claude/local/rebuild.hold'), false)
  } finally { r.done() }
})

test('a hold with no commit in it: refused, nothing written', () => {
  const r = repo()
  try {
    r.write('.claude/local/rebuild.hold', '')
    r.landing({ '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.match(res.stderr, /holds no commit/)
    assert.equal(clean(r), '')
  } finally { r.done() }
})

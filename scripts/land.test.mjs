import '../plugins/selo-flow/tests/long-temp.mjs'
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const plain = '# Changelog\n\nIntro.\n\n## 0.5 — 2026-11-18\n\n- Corrigé — ancien.\n'
const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' }

// A scratch main checkout with VERSION, changelog.md, the scripts and a rebuild-dist.mjs that only leaves a mark.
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
  for (const f of ['land.mjs', 'bump-version.mjs', 'plugin-version.mjs']) write(`scripts/${f}`, readFileSync(fileURLToPath(new URL(f, import.meta.url))))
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

// `project` BR-43: the same checkout holding a marketplace of two plugins, p 1.0.0 and q 2.0.0.
function pluginRepo() {
  const r = repo()
  const files = { '.claude-plugin/marketplace.json': JSON.stringify({ name: 'selo', plugins: ['p', 'q'].map((name) => ({ name, source: `./plugins/${name}` })) }) }
  for (const [name, version] of [['p', '1.0.0'], ['q', '2.0.0']]) {
    files[`plugins/${name}/.claude-plugin/plugin.json`] = `{\n  "name": "${name}",\n  "version": "${version}"\n}\n`
    files[`plugins/${name}/CHANGELOG.md`] = '# Changelog\n'
    files[`plugins/${name}/run.mjs`] = '1\n'
  }
  r.landing(files)
  const version = (name) => JSON.parse(r.git('show', `HEAD:plugins/${name}/.claude-plugin/plugin.json`)).version
  const changelog = (name) => r.git('show', `HEAD:plugins/${name}/CHANGELOG.md`)
  const subjects = (n) => r.git('log', `-${n}`, '--format=%s').trim().split('\n')
  return { ...r, version, changelog, subjects, isClean: () => r.git('status', '--porcelain', '--', 'plugins', 'VERSION', '.planning') === '' }
}

test('a plugin landed with its fragment: one release commit of its own, before the app\'s', () => {
  const r = pluginRepo()
  try {
    r.run('before')
    r.landing({ 'plugins/p/run.mjs': '2\n', 'plugins/p/changelog.d/w.md': 'minor: a feature\n\nWhy. Version {version}.\n', '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    const res = r.run('after')
    assert.equal(res.status, 0, res.stderr)
    assert.deepEqual(r.subjects(3), ['chore(release): 0.6', 'tools(tooling): release p 1.1.0', 'feat(x): landed'])
    assert.equal(r.git('log', '-1', '--skip=1', '--format=%b').trim(), 'Spec: none (plugin release)')
    assert.deepEqual([r.version('p'), r.version('q')], ['1.1.0', '2.0.0'])
    assert.match(r.changelog('p'), /p 1\.1\.0: a feature\n\nWhy\. Version 1\.1\.0\./)
    assert.equal(r.git('ls-tree', '-r', '--name-only', 'HEAD', 'plugins/p/changelog.d'), '')
    assert.ok(r.isClean())
  } finally { r.done() }
})

test('two plugins in one commit; a change without a fragment is a patch titled by its commits, tests alone nothing', () => {
  const r = pluginRepo()
  try {
    r.run('before')
    r.landing({ 'plugins/p/run.mjs': '2\n', 'plugins/q/changelog.d/w.md': 'major: a break\n' })
    assert.equal(r.run('after').status, 0)
    assert.equal(r.subjects(1)[0], 'tools(tooling): release p 1.0.1 and q 3.0.0')
    assert.match(r.changelog('p'), /p 1\.0\.1: feat\(x\): landed\n/)

    r.run('before')
    r.landing({ 'plugins/p/tests/a.test.mjs': '1\n' })
    assert.equal(r.run('after').status, 0)
    assert.deepEqual([r.subjects(1)[0], r.version('p')], ['feat(x): landed', '1.0.1'])
  } finally { r.done() }
})

test('a plugin whose version moved in the landing is not bumped again, a fragment aside', () => {
  const r = pluginRepo()
  try {
    const moved = (name, version) => ({ [`plugins/${name}/.claude-plugin/plugin.json`]: `{\n  "name": "${name}",\n  "version": "${version}"\n}\n`, [`plugins/${name}/run.mjs`]: '2\n' })
    r.run('before')
    r.landing({ ...moved('p', '1.5.0'), ...moved('q', '2.5.0'), 'plugins/q/changelog.d/w.md': 'patch: a fix\n' })
    assert.equal(r.run('after').status, 0)
    assert.deepEqual([r.version('p'), r.version('q')], ['1.5.0', '2.5.1'])
  } finally { r.done() }
})

test('a release without a fragment that failed is picked up by the next landing, its subject kept', () => {
  const r = pluginRepo()
  try {
    r.run('before')
    r.landing({ 'plugins/p/run.mjs': '2\n' })
    r.write('.git/hooks/pre-commit', '#!/bin/sh\nexit 1\n')
    assert.equal(r.run('after').status, 1)
    assert.equal(r.version('p'), '1.0.0')
    rmSync(join(r.dir, '.git/hooks/pre-commit'))

    r.run('before')
    r.landing({ 'a.txt': 'a\n' })
    const res = r.run('after')
    assert.equal(res.status, 0, res.stderr)
    assert.deepEqual([r.version('p'), r.version('q')], ['1.0.1', '2.0.0'])
    assert.match(r.changelog('p'), /p 1\.0\.1: feat\(x\): landed\n/)
  } finally { r.done() }
})

test('a fragment landed earlier and still waiting is folded, with no plugin change since before', () => {
  const r = pluginRepo()
  try {
    r.landing({ 'plugins/p/changelog.d/old.md': 'minor: waiting\n' })
    r.run('before')
    r.landing({ 'a.txt': 'a\n' })
    assert.equal(r.run('after').status, 0)
    assert.equal(r.version('p'), '1.1.0')
  } finally { r.done() }
})

test('plugins released whatever the app\'s release does: VERSION moved, or its bump refused', () => {
  for (const isRefused of [false, true]) {
    const r = pluginRepo()
    try {
      r.run('before')
      r.landing({ 'plugins/p/run.mjs': '2\n', ...(isRefused ? { '.planning/changelog.d/w.md': '- Supprimé — retiré.\n' } : { VERSION: '2.0\n' }) })
      const res = r.run('after')
      assert.equal(res.status, isRefused ? 1 : 0)
      if (isRefused) assert.match(res.stderr, /w\.md/)
      assert.equal(r.version('p'), '1.0.1')
    } finally { r.done() }
  }
})

test('a malformed plugin fragment: exit 1 naming it, the other plugin and the app released all the same', () => {
  const r = pluginRepo()
  try {
    r.run('before')
    r.landing({ 'plugins/p/changelog.d/bad.md': 'no level\n', 'plugins/q/changelog.d/w.md': 'patch: a fix\n', '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.match(res.stderr, /p: changelog\.d\/bad\.md/)
    assert.deepEqual([r.version('p'), r.version('q'), r.git('show', 'HEAD:VERSION')], ['1.0.0', '2.0.1', '0.6\n'])
    assert.ok(r.isClean())
    assert.equal(r.has('.claude/local/rebuild.hold'), false)
  } finally { r.done() }
})

test('another session\'s uncommitted fragments are left as they are, the committed ones folded', () => {
  const r = pluginRepo()
  try {
    r.run('before')
    r.landing({ 'plugins/p/changelog.d/mine.md': 'patch: mine\n', 'plugins/p/changelog.d/edited.md': 'patch: edited\n' })
    r.write('plugins/p/changelog.d/edited.md', 'minor: being edited\n')
    r.write('plugins/p/changelog.d/staged.md', 'major: staged\n')
    r.git('add', 'plugins/p/changelog.d/staged.md')
    r.write('plugins/q/changelog.d/untracked.md', 'major: untracked\n')
    assert.equal(r.run('after').status, 0)
    assert.deepEqual([r.version('p'), r.version('q')], ['1.0.1', '2.0.0'])
    assert.doesNotMatch(r.changelog('p'), /edited|staged/)
    assert.equal(r.read('plugins/p/changelog.d/edited.md'), 'minor: being edited\n')
    assert.equal(r.has('plugins/p/changelog.d/staged.md'), true)
    assert.equal(r.has('plugins/q/changelog.d/untracked.md'), true)
  } finally { r.done() }
})

test('a plugin whose only fragment is being edited waits: no patch in its place', () => {
  const r = pluginRepo()
  try {
    r.run('before')
    r.landing({ 'plugins/p/run.mjs': '2\n', 'plugins/p/changelog.d/w.md': 'minor: a feature\n' })
    r.write('plugins/p/changelog.d/w.md', 'minor: a better title\n')
    const res = r.run('after')
    assert.equal(res.status, 0)
    assert.match(res.stdout, /p: .*w\.md/)
    assert.equal(r.version('p'), '1.0.0')
  } finally { r.done() }
})

test('a dirty plugin.json or CHANGELOG.md stops that plugin, named, its edits kept', () => {
  const r = pluginRepo()
  try {
    r.run('before')
    r.landing({ 'plugins/p/changelog.d/w.md': 'patch: a fix\n', 'plugins/q/changelog.d/w.md': 'patch: a fix\n' })
    r.write('plugins/p/CHANGELOG.md', '# Changelog\n\nother session\n')
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.match(res.stderr, /plugins\/p\/CHANGELOG\.md/)
    assert.deepEqual([r.version('p'), r.version('q')], ['1.0.0', '2.0.1'])
    assert.equal(r.read('plugins/p/CHANGELOG.md'), '# Changelog\n\nother session\n')
  } finally { r.done() }
})

test('a failed plugin release commit puts its files back and never skips the app\'s release', () => {
  const r = pluginRepo()
  try {
    r.run('before')
    r.landing({ 'plugins/p/changelog.d/w.md': 'patch: a fix\n', '.planning/changelog.d/w.md': '- Ajouté — nouveau.\n' })
    r.write('.git/hooks/commit-msg', '#!/bin/sh\n! grep -q "^tools(tooling)" "$1"\n')
    const res = r.run('after')
    assert.equal(res.status, 1)
    assert.equal(r.version('p'), '1.0.0')
    assert.equal(r.has('plugins/p/changelog.d/w.md'), true)
    assert.equal(r.subjects(1)[0], 'chore(release): 0.6')
    assert.ok(r.isClean())
  } finally { r.done() }
})

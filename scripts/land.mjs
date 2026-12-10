// This project's own steps around selo's landing (CLAUDE.md « Versioning », `session` BR-56), from the checkout of main:
//   node scripts/land.mjs before         before `/selo-flow:pilot land {worktree…} --yes`: writes .claude/local/rebuild.hold
//       (« Rebuild on landing »), holding main's commit, so that `after` tells what the landing brought
//   node scripts/land.mjs after [major]  once the landing ended, whatever stopped it: unless VERSION changed on main since
//       `before` (a worktree landed changed it), VERSION, .planning/changelog.md and .planning/changelog.d clean,
//       bump-version.mjs (minor unless major is asked) and, when it folded an entry, the release commit
//       `chore(release): {next}`, body `Version: {next}`, naming VERSION, changelog.md and the fragments folded (`--only`
//       records their deletion; a failed commit puts them back to HEAD); prints `Changelog: {entry}` for each entry
//       folded. Last, a failure included: the hold removed, rebuild-dist.mjs run when rebuild.pending exists.
// Exit 1 on a failure (no hold, not on main, a dirty file, a malformed fragment, a failed commit), its reason on stderr;
// 2 a usage error.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { bump } from './bump-version.mjs'

const BASE = 'main'
const root = fileURLToPath(new URL('..', import.meta.url))
const local = `${root}.claude/local/`
const hold = `${local}rebuild.hold`
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' })

function onBase() {
  const branch = git('symbolic-ref', '-q', '--short', 'HEAD').trim()
  if (branch !== BASE) throw new Error(`run from the checkout of ${BASE}, not ${branch}`)
}

function before() {
  onBase()
  mkdirSync(local, { recursive: true })
  writeFileSync(hold, `${git('rev-parse', `refs/heads/${BASE}`).trim()}\n`)
}

function release(kind) {
  if (!existsSync(hold)) throw new Error('no .claude/local/rebuild.hold: run `node scripts/land.mjs before` before the landing')
  onBase()
  const start = readFileSync(hold, 'utf8').trim()
  if (!/^[0-9a-f]{40}$/.test(start)) throw new Error('the hold holds no commit: run `node scripts/land.mjs before` again')
  if (git('diff', '--name-only', start, `refs/heads/${BASE}`, '--', 'VERSION').trim()) return console.log(`VERSION changed on ${BASE} since before: no bump`)
  // The fragments too: a staged or untracked one (an interrupted landing's) would be folded into this release.
  const dirty = git('status', '--porcelain', '--', 'VERSION', '.planning/changelog.md', '.planning/changelog.d').split('\n').filter(Boolean).map((l) => l.slice(3))
  if (dirty.length) throw new Error(`not clean, another session's: ${dirty.join(', ')}`)
  // shortcut: bump-version reads six kinds (project BR-12), landing.mjs any word: a fragment it let land stops here,
  // named; fix it on main, then run `after` again. Upgrade when selo checks the project's kinds.
  const done = bump(root, { kind })
  if (done === null) return console.log('no changelog entry: no bump')
  const files = ['VERSION', '.planning/changelog.md', ...done.names.map((n) => `.planning/changelog.d/${n}`)]
  try {
    git('commit', '--only', '-m', `chore(release): ${done.next}`, '-m', `Version: ${done.next}`, '--', ...files)
  } catch (e) {
    git('restore', '--source=HEAD', '--staged', '--worktree', '--', ...files) // else every later `after` stops on them
    throw e
  }
  console.log(`${done.current} -> ${done.next}, committed chore(release): ${done.next}`)
  for (const e of done.entries) console.log(`Changelog: ${e}`)
}

function after(kind) {
  try {
    release(kind)
  } finally {
    rmSync(hold, { force: true })
    if (existsSync(`${local}rebuild.pending`)) spawnSync(process.execPath, [`${root}scripts/rebuild-dist.mjs`], { cwd: root, stdio: 'ignore' })
  }
}

const [step, kind, ...rest] = process.argv.slice(2)
if (rest.length || !((step === 'before' && kind === undefined) || (step === 'after' && (kind === undefined || kind === 'major')))) {
  console.error('usage: node scripts/land.mjs before | after [major]')
  process.exit(2)
}
try {
  if (step === 'before') before()
  else after(kind ?? 'minor')
} catch (e) {
  console.error(`land: ${e.stderr?.toString().trim() || e.message}`)
  process.exit(1)
}

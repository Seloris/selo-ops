// This project's own steps around selo's landing (CLAUDE.md « Versioning », `session` BR-56), from the checkout of main:
//   node scripts/land.mjs before         before `/selo-flow:pilot land {worktree…} --yes`: writes .claude/local/rebuild.hold
//       (« Rebuild on landing »), holding main's commit, so that `after` tells what the landing brought
//   node scripts/land.mjs after [major]  once the landing ended, whatever stopped it. First the selo plugins (`project`
//       BR-43): each plugin of the marketplace with committed fragments in its changelog.d, or changed since the
//       commit that last moved its version (its tests aside; so a failed release is taken up again), gets its next
//       version through plugin-version.mjs, in one commit
//       `tools(tooling): release {plugin} {version}[ and …]`; a fragment being edited stays, its plugin waiting when it
//       has no other. Then the app, whatever the plugins did: unless VERSION changed on main since `before` (a worktree
//       landed changed it), VERSION, .planning/changelog.md and .planning/changelog.d clean,
//       bump-version.mjs (minor unless major is asked) and, when it folded an entry, the release commit
//       `chore(release): {next}`, body `Version: {next}`, naming VERSION, changelog.md and the fragments folded (`--only`
//       records their deletion; a failed commit puts them back to HEAD); prints `Changelog: {entry}` for each entry
//       folded. Last, a failure included: the hold removed, rebuild-dist.mjs run when rebuild.pending exists.
// Exit 1 on a failure (no hold, not on main, a dirty file, a malformed fragment, a failed commit), its reason on stderr;
// 2 a usage error.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { bump } from './bump-version.mjs'
import { release as releasePlugin } from './plugin-version.mjs'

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

// The commit main was at when the landing began.
function heldCommit() {
  if (!existsSync(hold)) throw new Error('no .claude/local/rebuild.hold: run `node scripts/land.mjs before` before the landing')
  onBase()
  const start = readFileSync(hold, 'utf8').trim()
  if (!/^[0-9a-f]{40}$/.test(start)) throw new Error('the hold holds no commit: run `node scripts/land.mjs before` again')
  return start
}

// A failed commit puts the files back: else every later `after` stops on them.
function commitRelease(subject, body, files) {
  try {
    git('commit', '--only', '-m', subject, '-m', body, '--', ...files)
  } catch (e) {
    git('restore', '--source=HEAD', '--staged', '--worktree', '--', ...files)
    throw e
  }
}

const paths = (...args) => git(...args).split('\0').filter(Boolean)
const dirtyOf = (...files) => paths('status', '--porcelain', '-z', '--no-renames', '--', ...files).map((l) => l.slice(3))
const messageOf = (e) => e.stderr?.toString().trim() || e.message

// One plugin's next version, uncommitted: the files written, none when it has nothing to release.
function bumpPlugin(dir) {
  const fragments = paths('ls-tree', '-z', '--name-only', 'HEAD', '--', `${dir}/changelog.d/`).filter((f) => f.endsWith('.md'))
  const edited = new Set(dirtyOf(`${dir}/changelog.d`))
  const kept = fragments.filter((f) => edited.has(f))
  if (kept.length) console.log(`${dir.split('/').at(-1)}: left as they are, being edited: ${kept.join(', ')}`)
  const folded = fragments.filter((f) => !edited.has(f))
  let subjects = []
  // Since its last version, not since `before`: a release that failed at an earlier landing is still owed.
  const last = fragments.length ? '' : git('log', '-1', '--format=%H', '-G"version"', '--', `${dir}/.claude-plugin/plugin.json`).trim()
  if (last) {
    const change = [`${last}..HEAD`, '--', dir, `:(exclude)${dir}/tests`, `:(exclude)${dir}/changelog.d`]
    // The net change: a commit and its revert release nothing.
    if (paths('diff', '--name-only', '-z', ...change).length) subjects = paths('log', '-z', '--format=%s', ...change)
  }
  if (!folded.length && !subjects.length) return []
  const dirty = dirtyOf(`${dir}/CHANGELOG.md`, `${dir}/.claude-plugin/plugin.json`)
  if (dirty.length) throw new Error(`not clean, another session's: ${dirty.join(', ')}`)
  return releasePlugin(join(root, dir), folded.map((f) => join(root, f)), undefined, subjects).map((f) => `${dir}/${f}`)
}

function releasePlugins() {
  const marketplace = `${root}.claude-plugin/marketplace.json`
  if (!existsSync(marketplace)) return
  const errors = []
  const files = []
  const released = []
  for (const { name, source } of JSON.parse(readFileSync(marketplace, 'utf8')).plugins) {
    const dir = source.replace(/^\.\//, '')
    try {
      const written = bumpPlugin(dir)
      if (!written.length) continue
      files.push(...written)
      released.push(`${name} ${JSON.parse(readFileSync(`${root}${dir}/.claude-plugin/plugin.json`, 'utf8')).version}`)
    } catch (e) {
      errors.push(`${name}: ${messageOf(e)}`)
    }
  }
  if (released.length) {
    const subject = `tools(tooling): release ${released.join(' and ')}`
    try {
      commitRelease(subject, 'Spec: none (plugin release)', files)
      console.log(`committed ${subject}`)
    } catch (e) {
      errors.push(messageOf(e))
    }
  }
  if (errors.length) throw new Error(errors.join('\n'))
}

function releaseApp(kind, start) {
  if (git('diff', '--name-only', start, `refs/heads/${BASE}`, '--', 'VERSION').trim()) return console.log(`VERSION changed on ${BASE} since before: no bump`)
  // The fragments too: a staged or untracked one (an interrupted landing's) would be folded into this release.
  const dirty = git('status', '--porcelain', '--', 'VERSION', '.planning/changelog.md', '.planning/changelog.d').split('\n').filter(Boolean).map((l) => l.slice(3))
  if (dirty.length) throw new Error(`not clean, another session's: ${dirty.join(', ')}`)
  // shortcut: bump-version reads six kinds (project BR-12), landing.mjs any word: a fragment it let land stops here,
  // named; fix it on main, then run `after` again. Upgrade when selo checks the project's kinds.
  const done = bump(root, { kind })
  if (done === null) return console.log('no changelog entry: no bump')
  const files = ['VERSION', '.planning/changelog.md', ...done.names.map((n) => `.planning/changelog.d/${n}`)]
  commitRelease(`chore(release): ${done.next}`, `Version: ${done.next}`, files)
  console.log(`${done.current} -> ${done.next}, committed chore(release): ${done.next}`)
  for (const e of done.entries) console.log(`Changelog: ${e}`)
}

function after(kind) {
  try {
    const start = heldCommit()
    const errors = []
    for (const step of [releasePlugins, () => releaseApp(kind, start)]) {
      try {
        step()
      } catch (e) {
        errors.push(messageOf(e))
      }
    }
    if (errors.length) throw new Error(errors.join('\n'))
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
  console.error(`land: ${messageOf(e)}`)
  process.exit(1)
}

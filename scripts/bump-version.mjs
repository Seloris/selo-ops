// Landing version bump (CLAUDE.md, « Versioning »): node scripts/bump-version.mjs [major] [--base main] [--date YYYY-MM-DD] [--entry]
// Reads VERSION on refs/heads/{base}, writes the next one (minor by default), folds the worktree changelog fragments
// (.planning/changelog.d/*.md) under a `## {next} — {date}` heading and deletes them, dates a leftover `## Unreleased`.
// No fragment, no `## Unreleased` and no `## {next} — ` heading: no changelog entry, nothing written, exit 0.
import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function nextVersion(current, kind) {
  const m = /^(\d+)\.(\d+)$/.exec(current.trim())
  if (!m) throw new Error(`bad version "${current.trim()}"`)
  if (kind === 'major') return `${+m[1] + 1}.0`
  if (kind === 'minor') return `${m[1]}.${+m[2] + 1}`
  throw new Error('kind must be minor or major')
}

// The landing's day where it runs: toISOString's UTC day is the day before between midnight and 1 or 2 am in Paris.
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

// French kinds since the changelog turned French; English ones still read (project BR-12).
const ENTRY = /^- (Ajouté|Modifié|Corrigé|Added|Changed|Fixed) — \S/

export function parseFragment(name, text) {
  const lines = text.split(/\r?\n/).filter((l) => l.trim())
  const bad = lines.find((l) => !ENTRY.test(l.normalize('NFC')))
  if (bad !== undefined) throw new Error(`fragment ${name}: not an entry line: "${bad}"`)
  if (!lines.length) throw new Error(`fragment ${name}: no entry line`)
  return lines
}

// fragments: [{ name, entries }], already sorted by name. Returns the new changelog, or null when there is nothing to bump.
export function foldChangelog(crlf, next, date, fragments) {
  // core.autocrlf checkouts hold the file in CRLF: read and written in LF, git normalizes it either way.
  const text = crlf.replace(/\r\n/g, '\n')
  let out = text.replace(/^## Unreleased[ \t]*$/m, `## ${next} — ${date}`)
  if (/^## Unreleased/m.test(out)) throw new Error('changelog still has a "## Unreleased" heading')
  const entries = fragments.flatMap((f) => f.entries)
  const heading = new RegExp(`^## ${next.replace('.', '\\.')} — .*\\n(\\n)?`, 'm')
  if (!entries.length) return out === text && !heading.test(out) ? null : out
  const block = entries.map((e) => `${e}\n`).join('')
  if (heading.test(out)) return out.replace(heading, (h) => `${h.endsWith('\n\n') ? h : `${h}\n`}${block}`)
  const at = out.search(/^## /m)
  const section = `## ${next} — ${date}\n\n${block}`
  return at < 0 ? `${out.replace(/\n*$/, '\n\n')}${section}` : `${out.slice(0, at)}${section}\n${out.slice(at)}`
}

// The bump itself, from the checkout `root` (with its trailing slash): null when there is no changelog entry, nothing
// written; else VERSION and changelog.md written, the fragments deleted, and { current, next, names, entries }.
export function bump(root, { kind = 'minor', base = 'main', date = localDate() } = {}) {
  const current = execFileSync('git', ['show', `refs/heads/${base}:VERSION`], { cwd: root, encoding: 'utf8' }).trim()
  const next = nextVersion(current, kind)
  const dir = `${root}.planning/changelog.d/`
  const names = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.md')).sort() : []
  const fragments = names.map((name) => ({ name, entries: parseFragment(name, readFileSync(dir + name, 'utf8')) }))
  const file = `${root}.planning/changelog.md`
  const changelog = foldChangelog(readFileSync(file, 'utf8'), next, date, fragments)
  if (changelog === null) return null
  writeFileSync(file, changelog)
  writeFileSync(`${root}VERSION`, `${next}\n`)
  for (const name of names) unlinkSync(dir + name)
  return { current, next, names, entries: fragments.flatMap((f) => f.entries) }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const args = process.argv.slice(2)
    const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d)
    const flag = args.find((a) => a.startsWith('--') && !['--base', '--date', '--entry'].includes(a))
    if (flag) throw new Error(`unknown option "${flag}"`)
    const kinds = args.filter((a, i) => !a.startsWith('--') && args[i - 1] !== '--base' && args[i - 1] !== '--date')
    if (kinds.some((k) => k !== 'minor' && k !== 'major')) throw new Error(`unknown argument "${kinds.join(' ')}"`)
    const root = fileURLToPath(new URL('..', import.meta.url))
    const done = bump(root, { kind: kinds.includes('major') ? 'major' : 'minor', base: opt('--base', 'main'), date: opt('--date', localDate()) })
    if (done === null) {
      console.log('no changelog entry: no bump')
    } else {
      console.log(`${done.current} -> ${done.next}${done.names.length ? ` (folded ${done.names.join(', ')})` : ''}`)
      // --entry: the entries folded, for the done footer's Changelog: line.
      if (args.includes('--entry')) for (const e of done.entries) console.log(e)
    }
  } catch (e) {
    console.error(`bump-version: ${e.message}`)
    process.exit(1)
  }
}

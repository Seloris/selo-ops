// Landing version bump (CLAUDE.md, « Versioning »): node scripts/bump-version.mjs {minor|major} [--base main] [--date YYYY-MM-DD]
// Reads VERSION on refs/heads/{base}, writes the next one, dates the changelog's `## Unreleased` heading; fails unless
// the changelog ends with no `## Unreleased` and a `## {next} — ` heading.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function nextVersion(current, kind) {
  const m = /^(\d+)\.(\d+)$/.exec(current.trim())
  if (!m) throw new Error(`bad version "${current.trim()}"`)
  if (kind === 'major') return `${+m[1] + 1}.0`
  if (kind === 'minor') return `${m[1]}.${+m[2] + 1}`
  throw new Error('kind must be minor or major')
}

export function dateChangelog(text, next, date) {
  const out = text.replace(/^## Unreleased[ \t]*$/m, `## ${next} — ${date}`)
  if (/^## Unreleased/m.test(out)) throw new Error('changelog still has a "## Unreleased" heading')
  if (!out.includes(`\n## ${next} — `)) throw new Error(`changelog has no "## ${next} — " heading`)
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  try {
    const [kind, ...rest] = process.argv.slice(2)
    const opt = (n, d) => (rest.includes(n) ? rest[rest.indexOf(n) + 1] : d)
    const root = fileURLToPath(new URL('..', import.meta.url))
    const current = execFileSync('git', ['show', `refs/heads/${opt('--base', 'main')}:VERSION`], { cwd: root, encoding: 'utf8' })
    const next = nextVersion(current, kind)
    const file = `${root}.planning/changelog.md`
    const changelog = dateChangelog(readFileSync(file, 'utf8'), next, opt('--date', new Date().toISOString().slice(0, 10)))
    writeFileSync(file, changelog)
    writeFileSync(`${root}VERSION`, `${next}\n`)
    console.log(`${current.trim()} -> ${next}`)
  } catch (e) {
    console.error(`bump-version: ${e.message}`)
    process.exit(1)
  }
}

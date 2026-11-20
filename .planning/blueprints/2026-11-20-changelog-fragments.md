# Changelog fragments

Pages: none · Domain: `project` · Components: `api` (plus the root `scripts/` tooling and the instruction files)

## Spec delta
- project ~ BR-07 — « …its worktree, folder, branch, base branch, commit, subject, body, files, changelog entry, blueprint, when it became ready… » → « …its worktree, folder, branch, base branch, commit, subject, body, files, changelog entry (the one the entry names, else the first entry line of its worktree's changelog fragment, `.planning/changelog.d/{worktree}.md` in its folder, so that a work whose entry was not passed to the landing still shows it), blueprint, when it became ready… »

## Business decisions
- Where a worktree's work writes its entry → its own fragment `.planning/changelog.d/{worktree}.md`, same entry format, committed on its branch; never `.planning/changelog.md` (45 of 69 landing conflicts came from that file); a work committed straight on `main` keeps writing `changelog.md`
- Who folds it → the landing, through `scripts/bump-version.mjs`, in the landing commit: the fragment's entries under the new `## {next} — {today}` heading, the fragment deleted
- Version bump → always minor, no question, blueprint or not; major only when the person asks for it in the landing request or the session (« mineur ou majeur ? » asked 21 times, never major)
- The Journal (`projects` FR-18, `workbench` FR-12) → unchanged: it reads the base checkout, which never holds a fragment (the landing folds it in its own commit); an open work's entry shows in its PR detail (`workbench` FR-03), now from its fragment too
- Instruction files → root `CLAUDE.md` « Versioning » (which also overrides the selo-tagged « Specs » block's changelog sentence), `.claude/rules/planning.md`, the changelog's intro; selo's own rules are not edited here, the changes to propose are listed in the blueprint's report

## Technical defaults
- Fragment format → only entry lines `- {Added|Changed|Fixed} — {text}` (one per work expected), blank lines allowed; anything else, or no entry line, is malformed: `bump-version.mjs` exits 1 writing nothing
- `bump-version.mjs [major]` → minor by default; reads every `.planning/changelog.d/*.md` in the working tree (those the squash brought), inserts their entries (by file name, then file order) under a new `## {next} — {today}` heading above the newest one (first under an existing `## {next} — ` heading), deletes them, writes `VERSION`
- No fragment, no `## Unreleased`, no `## {next} — ` heading → nothing written, exit 0, « no changelog entry: no bump » (the landing's skip step becomes the script's); `## Unreleased` still dated as today, for works branched before this one, this work's own entry included (its landing runs under `main`'s current rules)
- The landing commit names `.planning/changelog.md`, `VERSION` and the fragment (its deletion) in `git commit --only`, the dirty check too: the landing entry's `files` list the fragment, not the other two
- API fragment read → from the worktree's folder on disk (no git process on the refresh, `session` BR-01), the worktree name already checked by `WORKTREE_NAME`; an unreadable or absent fragment gives no entry, never an error; the PR detail and the landing link (`session` BR-47) get it through the entry, the version lookup unchanged

### Decided during build
- Explicit `minor` argument → still accepted beside the default (main's current « Versioning » says `{minor|major}`, and this work lands under it)
- Unknown positional argument → refused, exit 1 (a typo must not bump minor silently)
- Folded entries' layout → one per line, no blank line between them, above the entries already under the heading (the fragment's blank lines dropped)
- A leftover `## Unreleased` with fragments → dated first, the fragments' entries then go first under that same heading (one heading per landing)
- Fragment read by the API → its first `- {Added|Changed|Fixed} — ` line only (one entry per work; the version and link lookups compare one line), none giving `null`; read in the landing reader, so every consumer of the entry gets it (one place, the entry's own `changelog` first)
- `changelog.md` with CRLF line endings (core.autocrlf checkouts) → read as LF, written in LF (git normalizes it), so an existing `## {next} — ` heading is still found
- Options other than `--base` and `--date` → refused, exit 1 (`--dry-run major` must not bump minor)
- Two landings at once in the base checkout → not supported: the script folds every fragment present, so CLAUDE.md « Versioning » says one landing at a time (smaller than a `--fragment` option)

## Stages
1. tooling — `tools(changelog-fragments): scripts — bump-version folds changelog fragments, minor by default`
2. api — `feat(changelog-fragments): api — a landing entry's changelog read from its worktree's fragment`
3. docs — `docs(changelog-fragments): instructions — worktree works write a changelog fragment, the landing folds it, minor bump`

## Tests
- tooling (`node --test scripts/bump-version.test.mjs`): fragment folded under `## {next} — {date}` above the newest heading; fragment removed and `VERSION` written; malformed fragment (a line not an entry, or no entry) refused with exit 1, nothing written; no fragment and no heading: no bump, nothing written; `## Unreleased` still dated; `major` only when asked
- api: entry with no `changelog` and a fragment in its folder reads the fragment's entry; the entry's own `changelog` wins over the fragment; absent or unreadable fragment gives `null`
- browser: none (no front change; the PR detail shows the same field)

## Progress
- [x] Stage 1 — tooling
- [x] Stage 2 — api
- [x] Stage 3 — docs
- [x] Review
- [-] Browser test: not run (no browser)
- [x] Spec merged

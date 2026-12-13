---
description: "Versioning: the VERSION file, a work's changelog entry or fragment, the bump of a main commit, and a landing's own steps (scripts/land.mjs). Use before writing a changelog entry, changing VERSION or landing."
paths:
  - "VERSION"
  - ".planning/changelog.md"
  - ".planning/changelog.d/**"
  - "scripts/land.mjs"
  - "scripts/bump-version.mjs"
---

# Versioning

The headings and the entry format: root `CLAUDE.md`, « Versioning ».

The app has a version, `MAJOR.MINOR` (no patch level), held in the root `VERSION` file alone (one line, `{MAJOR.MINOR}`); the web header shows it (`app` FR-03), read at build.

- **A work's own commits** (in a worktree, before its landing) write its changelog entry, same format, in its own fragment `.planning/changelog.d/{worktree}.md`, committed on its branch: entry lines only (`- {Ajouté|Modifié|Corrigé} — {text}`, one per work), blank lines allowed, nothing else. They never write `.planning/changelog.md` and never change `VERSION`. The footer's `Changelog:` line and `landing.mjs add --changelog` give that entry. A work never conflicts on `changelog.md` by itself, since it writes only its fragment; a sync conflict on that file follows selo's rule (both entries kept).
- **The landing session** (selo's rules, « Who lands », step 4), in the base checkout, lands through selo, `/selo-flow:pilot land {worktree…} --yes` (Selo Ops' landing request carries the `--yes`), one worktree or a release train of several (`session` BR-56, from « Tout merger » alone) alike: each worktree squashed into its own commit by `landing.mjs land --yes`, its fragment landed as it is (`changelog: fragments-keep` in `selo.yaml`; a malformed one stops its landing), with no bump and no `Version:` line, oldest first; a conflict or a duplicate id goes through `landing.mjs resync {worktree}` and `spec-check --renumber`, never by hand (selo's rules, « Conflicts »). Around it, this project's own steps are `scripts/land.mjs`: `node scripts/land.mjs before` first (the rebuild hold, « Rebuild on landing », `.claude/rules/rebuild-on-landing.md`), then, once the landing ended, whatever stopped it, a failure included, `node scripts/land.mjs after` (`after major` only when the person asks for it): unless `VERSION` changed on `main` since `before` (a worktree landed changed it), it checks `VERSION`, `.planning/changelog.md` and `.planning/changelog.d/` clean, runs `bump-version.mjs` (the next minor, every fragment folded under `## {next} — {today}` and deleted, `VERSION` written; no entry, no bump), commits `chore(release): {next}`, body `Version: {next}`, naming `VERSION`, `changelog.md` and the fragments folded, prints `Changelog: {entry}` for the footer, then lifts the hold and runs the pending rebuild; its header says the rest. Selo Ops counts each landing commit as its own PR, with the release's version (`project` BR-14).
- **A work committed straight on `main`** (no worktree) is its own landing: it writes no fragment, its entry goes in `.planning/changelog.md` under its own `## {next} — {today}` heading, and its last commit, the one carrying that entry, first runs `node scripts/bump-version.mjs` (no other session's changes in `VERSION` and `changelog.md`; `major` when the person asks; `--entry` prints the fragment entries it folded, for a bump run by hand over landed fragments) and names `VERSION` in its `git commit --only`.

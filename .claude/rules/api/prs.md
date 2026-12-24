---
description: "api — the landed PRs, the Journal, the deliveries. Use when changing the files it covers."
paths:
  - "api/src/features/projects/projects.journal.ts"
  - "api/test/projects/projects.{deliveries,journal,prs}.routes.test.ts"
  - "api/src/seed/demo.prs.ts"
---

# api — the PRs, the Journal, the deliveries

`workbench` FR-03, FR-26 to FR-28, `deliveries` FR-01 to FR-05, through `git()` of `sessions.git.ts` in the base checkout, on demand.

- **`GET …/landed?skip=`:** the first-parent commits of `refs/heads/{baseBranch}` (else `HEAD`) adding an entry to `.planning/changelog.md`, by batches of 31 until 30 are found and a 31st; `nextSkip` counts git commits, not PRs. The version: the body's `Version:` line, else the `## {M.m} — ` heading above its entry.
- **Files** (`…/landed/{sha}`, `…/landings/{worktree}/files`): `--diff-merges=first-parent`, no renames, split on `diff --git a/{p} b/{p}`, cut at `DIFF_MAX`; a sha or branch git lacks reads `null`. The sha is hex and peeled, both branch names are checked.
- **A changelog commit removing entry lines is a rewrite** (`project` BR-13, a translation): a PR only for the lines under a version heading it adds. The Journal (`linesOf`) gives each rewritten line the commit of the line at the same place in `git blame {sha}^`, followed back, within the newest 1000 commits.
- **A release commit** (`project` BR-14, `releasesOf`) folds fragments of `.planning/changelog.d`: each entry maps by its text to the commit that added it, that one a PR with the release's version, the release itself none unless it adds others. Its PRs stay on one page, which may hold fewer than 30.
- What git says of `HEAD` there is kept while its reflog, its ref and the changelog stay as they are (`keptAtHead`): the tickets read the links every 5 s.
- git failing: a `502` for the PRs; a release then reads as one PR; in `GET /v1/deliveries`, that project's error and no entry, never a `502`. A project with no changelog runs no blame.
- Tests: real temporary repositories.

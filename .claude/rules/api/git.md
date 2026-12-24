---
description: "api — git: touched files, diffs, rewritten commits. Use when changing the files it covers."
paths:
  - "api/src/features/sessions/sessions.git.ts"
  - "api/test/sessions/sessions.{diff,files,rebase}.routes.test.ts"
---

# api — git: touched files, diffs, rewritten commits

- **`git()` of `sessions.git.ts`** is read-only: `execFile`, no shell, literal pathspecs, no pager, external diff, textconv nor fsmonitor, no optional lock, 5 s, a capped output. Only one of the session's files and a recorded hex sha reach it. Its two writes: `init` (`projects.md`) and the corrections' `git worktree add` (`guided-reviews.md`).
- A summary or a diff (`GET /v1/sessions/{id}/files`, `…/diff`) runs when the person asks, never on the poll. git failing (timeout, missing) is a `502`, never a commit gone. Both keep the recorded shas.
- **Three reads run on the poll**, each kept, git failing never a `502`:
  - `commitPaths` (`session` BR-82, `filesOf`): the recorded commits' paths, 50 a `git log --no-walk --ignore-missing --cc`, a cut output read again by halves, each sha kept in memory (a commit never changes), a failure tried again after 30 s. Its place (`commitsPlaceOf`): a worktree's is its base checkout, there or removed, with `--relative` for a session opened in a subfolder.
  - `followRewrite` (`session` BR-46): an open worktree session's commits a rebase rewrote, replaced by the branch's commit of the same subject; kept 30 s per folder.
  - `firstParentLog`: a landing's commits (`landings.md`).

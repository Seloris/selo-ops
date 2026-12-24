---
description: "api — the sessions list and its service. Use when changing the files it covers."
paths:
  - "api/src/features/sessions/sessions.{routes,schema,service}.ts"
  - "api/src/app.ts"
  - "api/src/shared/reads.ts"
  - "api/test/sessions/sessions.routes.test.ts"
  - "api/test/sessions/sessions.{polls,state-table}.routes.test.ts"
---

# api — the sessions list and its service

`sessions.service.ts` composes the modules beside it. What each hides is in its own file here, read before changing that part: `ops-export.md` (status files, waits, working time), `conversation.md`, `claude-cli.md` (launch, stop, reply, queue), `git.md` (files, diffs, rewritten commits), `dev-agents.md` (orchestrators, sheet holds, switches), `bugs.md` (monitor), `reviews.md`, `guided-reviews.md`, `usage.md` (quota, a session waiting for its reset).

- **An export read is shared**, by every caller of one event loop turn (`oncePerTurn`), by a page's GETs for 1 s (`shared/reads.ts`): never mutate it. No database await ends a turn: before an action (stop, archive, reply), `await nextTurn()`, then check again. A loop, an action and a GET that writes read `fresh`.
- **`list()` or `all()`:** a question sheet's discussions are left out of `list()`; only `all()` and `both()` hold them, for the reply, the queue, the sheets, one session read by its id, the landing's stops, the cleanup's live folders, the titles of the servers and the stats. Any other reader takes `list()`.
- `GET /v1/sessions` is polled: git runs on it only through the kept reads of `git.md`.
- `worktreeState` (sessions-live FR-159): the folder on disk and in git's record, read once per repository per list (`landingReader.worktrees`).

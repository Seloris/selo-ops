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
- **What is open** (`session` BR-03, BR-117): `isClosed` alone says it, for every list, count and tool. `sessions.works.ts` is the one rule of a work not merged yet: the last work each session registered (`registeredWorks` in `app_settings`, written as its entry is read, since an entry goes merged or not alike), else its launched ticket (`TicketLink.work`); merged on `projects.onbase.ts`'s answer, git asked only once the entry is gone. `pendingWork` `ended`: open for that alone. A rule on a session at work reads `isLive` (`sessions.schema.ts`), never `isClosed`: the freeing, « Tester », a ticket's moves, a running landing, the push, the cleanup's live folders, the plugins' versions, the quota's waits.
- `worktreeState` (sessions-live FR-159): the folder on disk and in git's record, read once per repository per list (`landingReader.worktrees`).

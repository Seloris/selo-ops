---
description: "api — the tickets, and what a question or a research makes of them. Use when changing the files it covers."
paths:
  - "api/src/features/tickets/**"
  - "api/src/features/questions/**"
  - "api/test/tickets/**"
  - "api/test/questions/**"
  - "api/src/seed/demo.questions.ts"
---

# api — the tickets

The test choice: `test-queue.md`; a ticket's files: `attachments.md`.

- **The file:** `.planning/tickets.json` of the base checkout, read on each request and again before each write (the to-do list's one synchronous step), never committed. An entry that does not parse is kept and skipped; a file that is not JSON is a `503 tickets_unreadable`, never overwritten. `removed` keeps the sources of deleted tickets: never imported again.
- **A `GET` writes:** it imports the new ideas, to-dos and (Selo Ops' own project) bugs, follows the bugs' status and records a landing (`ticketOfWork`, BR-18), only when something changed.
- **The status served is `statusOf`'s, never the stored one:** `framing`, `building` and `review` are its session's step (`tickets.steps.ts`, `session` BR-91, BR-92), the step reached and its returns kept in `session_steps`, on each read and on the watch's tick; `in_progress` and `ready` are stored values only.
- **Moves:** `PATCH`'s `status` only between `new`, `accepted` and `archived` for a ticket not launched (`isStatusManual`, BR-29; else `409 move_needs_choice`, `step_follows_session`, `status_retired`); every other one is `POST …/move` with its `action`, `stop` reaching the children at work.
- **Sessions:** attached by itself on a read or on the tick (`attachTick`, `candidatesOf`, BR-27, BR-30), a « Non » kept in `refusedSessionIds`; a selo launch with no `ticketId` creates its ticket (`createdWithSession`, BR-28); a session naming a deleted ticket starts anyway. Launched as an orchestrator (BR-24), it needs no dev agent, and each child is recorded by `childLaunched`.
- **A bug reported from a session** (`researcher` BR-07, `ticket` BR-12, `questions.reportBug`): researched at once in Selo Ops' base checkout (`422 selo_ops_unknown`). The ticket is written before the question is finished, its `source` keeping it once; a failed research creates it from the text; a tickets file that cannot be written leaves the research running for the next tick, an hour past its timeout at most (`TICKET_RETRY_MS`).
- **`…/tickets/suggest`:** the to-do estimator's runner, no tool, 20 s; with images, `Read` alone, allowed on those paths only through `--settings` permissions, `--setting-sources project`, in a fresh empty folder of the OS temp folder, 60 s (`502 suggest_failed`, `504 suggest_timeout`).
- Tests use the fake estimator (`todoRuns`), the demo a fixed answer: never `claude`.

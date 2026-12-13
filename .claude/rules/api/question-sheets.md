---
description: "api — a session's question sheet. Use when changing the files it covers."
paths:
  - "api/src/features/question-sheets/**"
  - "api/test/question-sheets/**"
  - "api/src/seed/demo.sheets.ts"
  - "api/src/features/sessions/sessions.service.ts"
---

# api — a session's question sheet

- A session's question sheet (`question-sheet`, `src/features/question-sheets/`): `question_sheets` and `sheet_points` (every number ever used kept, statuses and send marks computed by `question-sheets.points.ts`, never stored), keyed on the session. `GET /v1/sessions/{id}/question-sheet`, `…/source` (the session's own text only, what its update request tells it to copy), `POST …/ask`, `PUT …/points/{number}`, `POST …/preview`, `…/send`, `…/close`, `…/reopen`; `GET /v1/sessions` adds `questionSheets` (state and counts). The request and the answers go straight through the reply (or `replyQueue.queue` with its `sheetItem`, its id written on the sheet first) with a 20 000 limit; the queue tells `queueSettled` of an item sent or cancelled, the tick gives back one dropped. The watch's tick reads the transcript from `readOffset` once the run's own export phase ended, after the prompt holding the request's id, else after the last prompt, for the last `question-sheet` fenced block. Its discussions (BR-10 to BR-13, `question-sheets.discussions*.ts`, `sheet_discussions`, `sheet_points.discussion_id`): `POST …/discussions/messages` (`main`, `new` or an id) starts a session through `launches.launch` (no parent, `READ_ONLY` refused tools) or goes on as a reply or a queued item (`sheet: "discussion"`), `POST …/discussions/{id}/close`, `GET …/discussions/{id}/conversation` (the thread, its frame and conclusion blocks stripped), `POST …/discussions/{id}/conclusions/{conclusionId}`. A discussion's session is left out of `sessions.list()`, by its record or by the first words of its prompts; only `sessions.all()` and `both()` hold it, for the reply, the queue, the sheets, one session read by its id, the landing's stops, the cleanup's live folders and the session titles of the servers and the stats: any other reader takes `list()`. The tick ends those of a closed sheet or an archived session and stops an ended one's process again a minute after a failure. The demo seeds four sheets and two discussions (`src/seed/demo.sheets.ts`).

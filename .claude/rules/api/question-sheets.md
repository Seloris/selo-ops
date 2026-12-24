---
description: "api — a session's question sheet. Use when changing the files it covers."
paths:
  - "api/src/features/question-sheets/**"
  - "api/test/question-sheets/**"
  - "api/src/seed/demo.sheets.ts"
---

# api — a session's question sheet

- `question_sheets` and `sheet_points`, keyed on the session: every number ever used is kept; statuses and send marks are computed by `question-sheets.points.ts`, never stored.
- The request and the answers go straight through the reply, or `replyQueue.queue` with its `sheetItem`, its id written on the sheet first; the queue tells `queueSettled` of an item sent or cancelled, the tick gives back one dropped. Limit: 20 000 characters.
- The watch's tick reads the transcript from `readOffset`, once the run's own export phase ended, after the prompt holding the request's id (else the last prompt), for the last `question-sheet` fenced block.
- **Discussions** (BR-10 to BR-13, `question-sheets.discussions*.ts`): a session of its own, no parent, the `READ_ONLY` tools refused. It is left out of `sessions.list()`, by its record or the first words of its prompts; only `sessions.all()` and `both()` hold it, for the readers `sessions.md` names: any other takes `list()`. The tick ends those of a closed sheet or an archived session, and stops an ended one's process again a minute after a failure.

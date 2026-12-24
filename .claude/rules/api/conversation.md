---
description: "api — a session's conversation. Use when changing the files it covers."
paths:
  - "api/src/features/sessions/sessions.{conversation,received}.ts"
  - "api/src/seed/demo.conversation.ts"
  - "api/test/sessions/sessions.{conversation*,received}.test.ts"
---

# api — a session's conversation

- `GET /v1/sessions/{id}/conversation` (`session` BR-27): the transcript of a session the server finds, never a path from the request (the export's `transcriptPath`, else `{config dir}/projects/{rootKey}/{sessionId}.jsonl` or another case of that folder; outside selo, the one its process writes).
- Read backwards in 64 KB chunks until 200 messages are whole (`before`), or forward from `from` for the refresh: both offsets checked as a line start of the file (else `400`). Whole lines only: a last line being written waits for the next read. Tool results are never parsed.
- A message the person did not type (sessions-live FR-162, `sessions.received.ts`) has `received` beside its `parts`, which the launches read (`session` BR-43). A report's failure is paired on `origin.senderTaskId` with the next `<task-notification>` of that `<task-id>`: its `<tool-use-id>` is never the report's. The sender is the one known session behind `origin.from` (`session_links`' desktop id, else its id).
- A reference into the attachments folder becomes an `attachment` part (`attachments.md`); a Selo Ops tool's call shows its target (`seloOpsTargetOf`).

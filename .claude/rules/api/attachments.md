---
description: "api — the files attached to a message. Use when changing the files it covers."
paths:
  - "api/src/features/attachments/**"
  - "api/test/attachments/**"
---

# api — the files attached to a message

- `POST /v1/attachments` (`session` BR-55): one raw body, 10 MB, its type told by its first bytes, never its name (`415 attachment_type_refused`, unless `?anyType=true`, a ticket's file, `ticket` BR-14: `.bin` added when its content does not match an image's or a PDF's extension).
- Stored as `{attachments folder}/{uuid}/{name}`: `ATTACHMENTS_DIR`, else `attachments` beside `PGLITE_DIR`, never the ops export; nothing is ever removed.
- `GET /v1/attachments/{id}`: a uuid looked up, never a path; anything but an image or a PDF is a download, so that a stored page or script never runs on this origin.
- A reply's or a launch's ids (5 at most) are checked before anything stops or starts (`400 attachment_unknown`). A reply appends `[attached: {absolute path}]` per file; a launch's command must already hold each (`400 attachment_not_in_command`). The conversation reader turns that reference into an `attachment` part.
- A ticket keeps `{id, name, isImage}`; its launch hands the ids in the dev agent's work event, which asks the launch to carry them. Tests: `ctx.attachmentsDir`.

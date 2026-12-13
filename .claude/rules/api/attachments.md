---
description: "api — the files attached to a message. Use when changing the files it covers."
paths:
  - "api/src/features/attachments/**"
  - "api/test/attachments/**"
  - "api/src/features/sessions/sessions.conversation.ts"
  - "api/src/features/tickets/**"
  - "api/src/features/launches/**"
  - "api/src/seed/demo.conversation.ts"
---

# api — the files attached to a message

- The files attached to a message (`session` BR-55, `src/features/attachments/`): `POST /v1/attachments` takes one file as the raw body (10 MB at most, its name `encodeURIComponent`'d in `X-File-Name`), its type told by its first bytes (PNG, JPEG, GIF, WebP, PDF; else `415 attachment_type_refused`, unless `?anyType=true`, a ticket's file, `ticket` BR-14, which keeps its own name, `.bin` added to an image's or a PDF's extension its content does not match), stored as `{attachments folder}/{uuid}/{sanitised name}`, the name ending with its type's extension; the folder is `ATTACHMENTS_DIR`, else `attachments` beside `PGLITE_DIR` (`api/.data/attachments`), never the ops export; nothing is ever removed. `GET /v1/attachments/{id}` serves a held id (a uuid looked up, never a path; anything else `404`), any name but an image's or a PDF's as `Content-Disposition: attachment`, so that a stored page or script never runs on this origin. A ticket keeps its files as `{id, name, isImage}` (`attachments` on create, the whole list on `PATCH`, each id checked held); its launch appends their references to the request and hands their ids in the dev agent's work event, which asks the launch to carry them (`attachments` in its body, the references in its command). A reply's or a launch's `attachments` (uuids, 5 at most) checked held (`400 attachment_unknown`) before anything stops or starts: a reply appends `[attached: {absolute path}]` per file after its text, a launch's command must already hold each reference (`400 attachment_not_in_command`). The conversation reader turns a reference into the attachments folder into an `attachment` part. Tests use `ctx.attachmentsDir`; the demo its temporary folder, one seeded message carrying an image and a PDF (`src/seed/demo.conversation.ts`).

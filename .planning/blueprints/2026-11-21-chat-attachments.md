# Chat attachments

Pages: `sessions-live` · Domain: `session`, `project` · Components: `api`, `web`, `desktop`

## Spec delta
- session + BR-55 — A message to a session takes attached files (`sessions-live` FR-133): PNG, JPEG, WebP and GIF images and PDF, read from the file's content, not its name, 10 MB at most each and 5 at most per message; each file is stored by Selo Ops in its own data folder as soon as it is added, shows as a thumbnail (an image) or a chip with its name (a PDF) with « Retirer » until the message goes, and « Envoyer » waits while one is still stored; a file refused gives « Type non accepté : images PNG, JPG, WebP, GIF ou PDF », « Fichier trop lourd : 10 Mo au plus » or « 5 fichiers au plus par message » under the field, the others kept; the prompt sent carries each file's absolute path in a reference Claude reads with its Read tool, never the file's content, after the text of a reply (BR-29) and after the request in a launch's command (`sessions-live` FR-47); a message sent clears its files, a refused or failed one keeps them, and a file Selo Ops no longer holds refuses the message.
- session ~ BR-29 — « …the prompt is trimmed, 1 to 2000 characters (an orchestrator's… » → « …the prompt is trimmed, 1 to 2000 characters, followed by its attachments' references (BR-55) (an orchestrator's… »
- project ~ BR-09 — « …« Dev maintenant » sends the text as a reply to the session its page names (`session` BR-28);… » → « …« Dev maintenant » sends the text, with its attached files (`session` BR-55), as a reply to the session its page names (`session` BR-28);… »
- sessions-live + FR-133 — « Répondre » (FR-71), « Dev maintenant » and « Libre » of the multi-action input (FR-115, `project` BR-09) and the request of the « Nouvelle session » window (« Que veux-tu faire ? » of FR-45, « Demande » of FR-46) take attached files (`session` BR-55): the field is a drop target, outlined while a file is dragged over it, a paste of files adds them, and « Joindre », a paperclip icon button beside « Envoyer » or under the request (« Joindre une image ou un PDF » on hover), opens the file picker; the files show in a row under the text, kept when the window switches mode (FR-44), hidden and not sent while another action of the multi-action input or a blueprint in place of the request is chosen.
- sessions-live ~ FR-47 — « …Its copy button copies it.… » → « …The files attached to the request follow it as their references (`session` BR-55), before any flag. Its copy button copies it.… »
- sessions-live ~ FR-69 — « …an image as « Image »; what Claude Code writes… » → « …an image as « Image », each file attached from Selo Ops (`session` BR-55) as a small thumbnail for an image or a chip with its name for a PDF, a tap opening it whole in a new tab, its reference not shown; what Claude Code writes… »
- sessions-live ~ FR-24 — « …when its prompt is an image alone (`session` BR-10). » → « …when its prompt is an image alone (`session` BR-10). The references of the files attached to a request (`session` BR-55) never show in it. »
- sessions-live + Non-goal: « Attaching files to the one-line reply of a row (FR-126), to « Oui, commit » (FR-117), to « Idée », « Bug », « À faire » or « Recette », other types than images and PDF, or cleaning up the stored files: they stay in Selo Ops' data folder once sent. »

## Business decisions
- Types, sizes, storage, paths in the prompt, thumbnails, French refusals, optional contract field → as the request says (stated by the person).
- Which inputs take files → « Répondre », « Dev maintenant » and « Libre » (the detail and the Dashboard Projet), the « Nouvelle session » request; not a row's one-line reply nor the non-reply actions (their prompts become ideas, to-do items, bugs, recettes).
- Files with no text → refused, « Envoyer » stays disabled while the text is blank (a reply and a request already require text; BR-29 keeps its minimum).
- Stored files → kept, no cleanup (the thread shows them later; a cleanup is a later work).

### Decided during build
- The references in a request the page shows (the list row, the detail, a session's title) → hidden (FR-24's `~` line); the Remote Control name shows none either (the page names it from the form's request, without the references); only the push, written by the API from the request, still shows the paths, left open (a later work) (the row is what the person reads most; the paths are long and say nothing to them).
- A session reading an attached file outside its folder → no extra option: a session not in « Mode auto » may stop once on Claude Code's permission ask to Read the file, answered from Selo Ops like any permission wait (BR-33) while the phone mode is on (BR-32), else in Claude Code's own dialog (a resume takes no option, BR-29, so `--add-dir` cannot reach a reply; a launch alone getting it would make the two paths differ).

## Technical defaults
- Upload → `POST /v1/attachments`, one file per request as a raw body (the dictation route's way, 10 MB limit), its name in a header; returns `{ id, name, isImage, path }`; `GET /v1/attachments/{id}` serves it (id a uuid, no path from the client); type checked by its signature bytes.
- Storage → `{folder of PGLITE_DIR}/attachments/{id}/{sanitised name}` (`api/.data/attachments`), an `ATTACHMENTS_DIR` override, a temp folder in tests and the demo; never the ops export, which the plugin owns.
- Reference → `[attached: {absolute path}]`, one per file, space-separated; the conversation reader turns a reference whose path lies in the attachments folder into a new `ConversationPart` `attachment` (`id`, `name`, `isImage`).
- Reply → `replyBodySchema` gains `attachments: uuid[]` (at most 5, optional); the service appends the references after the trimmed text, an unknown id 400.
- Launch → the web writes the references into the command right after the request and its `@{file}`s (flags stay last; FR-47's foot and FR-61's recap show what runs); `launchSessionSchema` gains `attachments: uuid[]` (at most 5, optional), each id checked held and its reference in the command, else 400.
- Web → one shared attachments hook and row (drop, paste, pick, upload, chips) used by `ReplyForm`, `MultiActionInput` and the « Nouvelle session » request; the type, size and count check a pure module giving the French message.
- Desktop → the main window's `dragDropEnabled: false` (Tauri 2 keeps file drops from the webview otherwise).

### Decided during build
- Name header → `X-File-Name`, `encodeURIComponent`'d by the page (a header carries Latin-1 only; French names have accents).
- Stored name → path separators, Windows' forbidden characters, `[` `]` and control characters replaced by `_`, leading dots and trailing dots or spaces dropped, 100 characters at most, `file` when empty, then the sniffed type's extension appended unless it already ends with it (`isImage` and the served `Content-Type` then come from the name; `X-Content-Type-Options: nosniff` on GET).
- Refusal codes → `415 attachment_type_refused`, `413 payload_too_large` (the shared body limit), `400 attachment_empty`, `400 attachment_unknown` (an id not held, a reply or a launch), `400 attachment_not_in_command` (a launch) (stable codes the page maps to its French messages).
- Reply's prompt → the trimmed text, a blank line, then the references separated by a space; the attachment ids checked before the session's stop (an unknown file never stops a running session).
- A free session's exchange (BR-43) → its text parts only, as before: an attachment part is left out of it (the exchange quotes text).
- Ignored by git → `.gitignore` line `**/.data/attachments/` (beside `**/.data/pglite/`).
- Type check in the page → none: the page checks the size and the count, the API the type from the content and the page words its `415` (a client check would read the name; the picker's `accept` still offers the five types).
- The usual replies (« Continue », « Oui, commit ») and a row's one-line reply → send no files, the files typed stay (non-goal of FR-126 and FR-117).
- Upload in the page → a plain `uploadAttachment` of the sessions' `data/`, passed by the pages as `onUpload` to `ReplyForm`, `MultiActionInput` and `NewSessionDialog`, whose `useAttachments` holds the row (a UI component calls no client); no query cache (a stored file is read back by its URL only).
- A file removed while it is stored, or files left in a closed form → stay in Selo Ops' folder (no cleanup, Business decision).
- Thread → each attachment part on its own line, under the message's text (the reader's part order).
- Demo → the conversation session gets one person message with a seeded PNG and PDF (in the demo's own attachments folder) and Claude's Read of it, for the thread's thumbnails.

## Stages
1. api — `feat(chat-attachments): api — files stored, served, and referenced in replies and launches`
2. web — `feat(chat-attachments): web — drop, paste or pick images and PDF in « Répondre », the multi-action input and « Nouvelle session », shown in the thread`
3. desktop — `feat(chat-attachments): desktop — file drops reach the window`

## Tests
- api: Vitest — each type stored, a wrong type, a renamed file (signature mismatch) and an 11 MB file refused with its code; GET of a held id, an unknown or malformed id 404; a reply with attachments appends the references, a sixth or an unknown id 400; a launch whose id is unknown or whose reference is missing from the command 400; the conversation reader turns references into `attachment` parts and leaves a foreign path as text.
- web: Vitest on pure modules — the type, size and count check and its French messages, the command with references before the flags (`newSession.ts`), the reply's attachments cleared on success and kept on failure.
- desktop: none (one config key, checked by the browser test in the desktop app when the person runs it).
- browser: demo — attach by pick and by paste in « Répondre », by drop in the « Nouvelle session » request; a refused type, a too heavy file, a sixth file; a sent reply's thumbnails in « Conversation » (a seeded message with one image and one PDF); 1280, 640 and 360 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Stage 3 — desktop
- [x] Review
- [x] Browser test
- [x] Spec merged

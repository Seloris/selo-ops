# Conversation

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- sessions-live + FR-67 — « Conversation », a section of the detail between « Récap et commits » and « Déroulé de la session », shows the session's transcript (`session` BR-27) read-only as a thread of messages, oldest first and the newest at the bottom, each headed « Toi » or « Claude » with its time (with the day when it is not today, as FR-36), for a session outside selo too; its heading counts the messages shown; a transcript that cannot be read shows « Conversation indisponible : transcript introuvable ou illisible. », one with no message yet « Aucun message pour l'instant. ».
- sessions-live + FR-68 — The thread shows the latest 200 messages at first and is read again on each refresh of the page (FR-02) while the section is unfolded, the messages that arrive added below; it scrolls inside the section, opens on its newest message and follows the new ones while the person is at its bottom, else stays where they read; « Plus anciens », at its top while the transcript holds older messages, adds the 200 before the oldest shown above them without moving what the person reads; below 640 px it takes the screen's width, so that it reads on a phone first.
- sessions-live + FR-69 — A message of the person shows what they typed, line breaks kept: a slash command as its command line (« /selo-flow:pilot … »), each text pasted between `<pasted_content>` tags folded into « Texte collé (N lignes) », which a tap unfolds or folds back, an image as « Image »; what Claude Code writes in the person's name (a skill's expanded instructions, a command's output, a task notification, a reminder, a compaction summary) and the tools' results are never messages.
- sessions-live + FR-70 — A message of Claude (one reply of the model) shows its text, line breaks kept, and each tool call it made as one line, the tool's name then its target (the file, the command, the search pattern, the URL, the subagent's task or the skill; the name alone otherwise), cut to one line with « … » and whole on a tap; its thinking stays hidden, except in a reply with neither text nor tool call whose thinking is plain text, shown as the message since some models write their visible reply so; a reply with nothing left to show is no message.
- sessions-live ~ FR-31 — « … By default the side panel shows « Ce qui est attendu », « Action suivante », « Peut-on fermer la session ? » and « Récap et commits » unfolded … » → « … By default the side panel shows « Ce qui est attendu », « Action suivante », « Peut-on fermer la session ? », « Récap et commits » and « Conversation » unfolded … »
- sessions-live + Non-goal: « Writing in « Conversation », or showing there a tool call's input or result, Claude's hidden thinking, a subagent's own exchanges or a question not answered yet: Claude Code writes a question to the transcript once answered, « Ce qui est attendu » shows it meanwhile. »
- session ~ BR-01 — « … for a turn end it missed (BR-23), and Claude Code's list … » → « … for a turn end it missed (BR-23) and for a session's conversation (BR-27), and Claude Code's list … »
- session + BR-27 — A session's conversation is read from its own transcript only (the one the export names, else the one Claude Code keeps for its id under the session's folder; for a session outside selo, the one its running process writes), never from a file or a path the caller names, never from a subagent's transcript, never written; while a detail shows it, its newest part is read again every 5 s, an older part once, when the person asks for it (`sessions-live` FR-68).

## Business decisions
- Where the conversation shows → its own section of the detail after « Récap et commits », unfolded by default in the side panel (on a phone the detail is the whole screen and the thread is what the person opens it for)
- Sessions outside selo → shown too (the transcript is Claude Code's, not the export's, and it is often all Selo Ops knows of them; FR-30 unchanged)
- Tool calls → one line, name and target, the whole target on a tap, never the input nor the result (a remote follows the exchange; results weigh megabytes and the CLI or the app holds them)
- Thinking → hidden, shown only as the text of a reply with neither text nor tool call (fleet-architecture §9.12), judged per reply, never per transcript line (each block is a line of its own)
- Prompts → a slash command as typed and its expanded skill hidden; a paste folded with its line count; the latest 200 messages, then « Plus anciens » by 200 (the request)

### Decided during build
- « [Request interrupted by user…] » lines → never messages (Claude Code writes them in the person's name, FR-69)
- Messages Claude Code writes in Claude's name (`<synthetic>` model: « No response requested. », an API error) → never messages (FR-70: a message of Claude is one reply of the model)
- A bash-mode command (`!`) → shown as « ! {command} », its output never (the person typed the command, FR-69; review)

## Technical defaults
- API → `GET /v1/sessions/:id/conversation` with an optional `before` (an older page) or `from` (the refresh) byte offset, each a non-negative integer at a line start of the file (else 400); the transcript resolved on the server from the session found (the export's `transcriptPath`, else the `exportTranscriptOf` lookup; outside selo, `findTranscript`); an unknown id 404, a missing or unreadable transcript `isAvailable: false`; the response gives the messages and the offset of the oldest one (null at the transcript's start)
- Reading → backwards from the end (or from `before`) in chunks until 200 messages are whole, so a transcript of megabytes costs its tail; the reader injected into `createSessionService` as `git` is, tested on jsonl fixtures in a temp folder, never a real `~/.claude`
- Messages → a reply is the main-thread assistant lines sharing one `message.id`; a person message is a user line with text, not `isMeta`, `isSidechain`, `isCompactSummary` nor `isVisibleInTranscriptOnly`, no `tool_result`; `<command-name>` and `<command-args>` give « /name args »; a line of wrapper tags only (`<local-command-stdout>`, `<task-notification>`, `<system-reminder>`…) dropped; a message's text sent as parts (text, pasted with its text) so the web folds them; the tool target picked in the API (`file_path`, the command's first line, `pattern`, `url`, `description`, `skill`)
- Refresh without gaps → the live query reads `from` the oldest offset of its first read, so the thread grows below and never leaves a hole under an older page; older pages are their own queries, read once (`staleTime: Infinity`), never `useInfiniteQuery`, which refetches every page; nothing is read while the section is folded
- Text → plain text with line breaks kept, no markdown (no markdown library in `web`; shortcut: markdown reads raw, a library is a later choice)
- Section → `conversation` in `DETAIL_SECTIONS`, not in the panel's default folded list; first of the wide stack in full screen; a new `--hue-conversation` token (light and dark in overrides.css) and a speech-bubble icon
- Demo → one export session gets a seeded transcript: a slash prompt with its expanded skill, a paste, replies with hidden thinking, a thinking-only reply, tool calls of each target kind and their results, over 200 messages

### Decided during build
- `before` and `from` together → 400 (one read is either an older page or the refresh)
- Response → `{ isAvailable, messages: [{ offset, role: person | claude, at, parts }], before }`, a part `text`, `pasted`, `image` or `tool` (`name`, `target`); a message's `offset` (its first line's) is its key and lets the web join pages (unique, ordered)
- Offsets → digits only (`^\d{1,15}$`), a repeated parameter refused; checked against the resolved file (≤ its size, 0 or after a newline)
- Whole lines only → a last line without its newline is one Claude Code is still writing, read on the next refresh
- Wrappers in a person's text → every custom tag block (a hyphen or an underscore in its name: `system-reminder`, `task-notification`, `local-command-stdout`, `artifact-view-context`…) dropped wherever it sits; `<pasted_content>` split out wherever it sits; image blocks in their place
- Tool target → the first non-empty of `file_path`, `command`, `pattern`, `url`, `description`, `skill`, its first line; `server_tool_use` (the advisor) shown as a tool line, its result never
- Tool results → their lines never parsed (matched raw on `"type":"tool_result"`, which any text escapes), since they weigh megabytes
- Refresh → reads its whole span from `from` each time (shortcut: fine for a local transcript; a cache by size when a thread left open for hours weighs too much)
- Path → resolved in the service without the link sync of `findSession` (a 5 s read writes nothing); `OutsideSession` gives its `transcriptPath`, `OutsideSessionReader.exportTranscript` the lookup under the session's folder
- Thinking-only reply → shown only when its `stop_reason` is not `tool_use` (Claude Code writes every line of a reply with its final stop reason; a tool stop's call line may not be written yet; review)
- A slash command's arguments → through the paste split, a paste in them folded (review)
- Live anchor → kept per session in the hook, across a failed or unavailable read, so the next read never starts a new page above a hole (review)
- Scroll → after every render: a prepend keeps what the person reads in place, growth below (a new message, a reply getting its tool lines) is followed while they are at the bottom, a notice that replaced the thread makes it open on its newest message again (review)
- An older page that failed → read again on « Plus anciens » (review)
- Folded heading → its count only, no preview of the last message (nothing is read folded, a preview would be stale; FR-31; review)

## Stages
1. api — `feat(conversation): api — a session's transcript read as messages, the latest 200 first`
2. web — `feat(conversation): web — « Conversation » thread in the session detail`

## Tests
- api: the reader on fixtures — a prompt, a slash command with its meta line hidden, a paste in parts, tool results, sidechain and compaction lines hidden, a reply grouped by `message.id` with its tool lines (each target kind), hidden thinking, a thinking-only reply shown, thinking with a tool call hidden, a cut first line, the 200 cap and `before` down to null, `from`; routes — unknown id 404, `before`/`from` not an integer or not at a line start 400, an export session through `transcriptPath` and through the lookup, a session outside selo, a missing transcript unavailable, a `path` query ignored
- web: Vitest on the pure helpers — the older pages and the live page joined in order, a paste's line count, the time label (day when not today)
- browser: demo, the seeded session's detail at 1280, 640 and 360 px: opens on the newest message, « Plus anciens » adds older ones above without a jump, a paste unfolds, a tool line shows its whole target, the thinking-only reply shows, no request while folded; a session outside selo shows its conversation

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged

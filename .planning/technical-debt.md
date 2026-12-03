# Technical debt

A flat list, no sections, priorities or metadata, new items appended at the bottom. Format: `- **<Short title> (<scope>):** <One sentence stating what is wrong or missing, not how to fix it>. See [<File>](<relative-path>).`

- **Flags never pruned (api, push):** The ids of flagged sessions gone from the export stay in the notify choice, and past 2,000 flags every save of the choice is refused. See [push.schema.ts](../api/src/features/push/push.schema.ts).
- **Conversation refresh rereads its span (api, sessions-live):** While « Conversation » is unfolded, every 5 s refresh reads and parses the transcript from the first read's anchor to its end again, tool results included, which grows with a thread left open for hours. See [sessions.conversation.ts](../api/src/features/sessions/sessions.conversation.ts).
- **Desktop app tied to its checkout (desktop):** The tray app starts Selo Ops from the checkout it was built in, compiled into it, so moving the repository or using another checkout needs a rebuild. See [process.rs](../desktop/src-tauri/src/process.rs).
- **Researcher read-only at start only (api, researcher):** Claude Code's file-writing tools are refused to the researcher when it starts, but a resume takes no option, so after a stop or a `/clear` its read-only rule rests on its instructions alone. See [sessions.sleepers.ts](../api/src/features/sessions/sessions.sleepers.ts).
- **Sheet discussion thread capped (web, sessions-live):** A question sheet's discussion shows only its latest 200 messages, with no « Plus anciens », so an older part of a long discussion cannot be read there. See [useQuestionSheet.ts](../web/src/features/question-sheets/data/useQuestionSheet.ts).

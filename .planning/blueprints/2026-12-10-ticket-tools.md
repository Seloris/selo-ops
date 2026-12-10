# Ticket tools

Pages: none · Domain: `ticket`, `dev-agent` · Components: `api`

## Spec delta
- ticket + BR-22 — A project's dev agent (`dev-agent` BR-01, its predecessors standing for it as `session` BR-76 says) gets, beside its orchestrator tools (`session` BR-76), four tools on the tickets of the project it is recorded for, and of no other: list them (number, type, status, title, fiche, due date, stall, handed or not), create one (BR-02, in « À trier » or « Accepté »), edit one (its title, its type's texts, its status as BR-23 says) and launch one (BR-06, with launch choices as the person's); no tool deletes a ticket or writes the bug list, and any other session (a plain orchestrator, a child, a research, the bug monitor, a free session) gets none of them and is refused on them, so that a project's tickets are managed by its own dev agent alone.
- ticket + BR-23 — The dev agent moves a ticket to « À trier » or « Accepté » only while it was never handed (BR-06), and to « Archivé » from any status but « Livré », a landed ticket keeping its status; its move is a status set by hand (BR-07), so that the links no longer move it until it is launched again and a bug of the bug list no longer moves its ticket (BR-05), the bug's own status left as the bug monitor and Selo Ops write it; « En cours » comes only from a launch, « Prêt à merger » and « Livré » only from its work's landing and the changelog (BR-07), a move to them refused, so that a ticket's status never claims a launch or a landing that did not happen; an idea it accepts out of triage becomes a dev (BR-17), and the history (BR-09) keeps its moves and edits as anyone's, naming no author.
- dev-agent ~ BR-03 — « Its instructions are the orchestrator instructions (`session` BR-39) and six rules: » → « Its instructions are the orchestrator instructions (`session` BR-39), the rule of its ticket tools (BR-16) and six rules: »
- dev-agent + BR-16 — Its instructions say to use its ticket tools (`ticket` BR-22) on the person's request about a ticket, and to keep a ticket's status true when a work it follows changes state (a work dropped: « Archivé »), never deciding a business question in the person's place; the tools act only on its own project's tickets, a handed work handed on from another project (BR-14) being that project's ticket, never edited nor launched by them; a ticket not launched yet starts only through its launch tool, never through a child of its own before it, and after that launch it starts nothing until the work comes back as a handed work (BR-10), which, whoever launched it, starts as a handed work, never through the launch tool, so that the ticket records the session at work on it (`ticket` BR-06, BR-11) and the work starts once; a bug's fix the launch hands to another project's dev agent (`bug-monitor` BR-17) never comes back to it, and it tells the person which project's dev agent has it.

## Business decisions
- Who → the dev agent alone, on its own project's tickets; a plain orchestrator, a child, a research, the bug monitor get none; the research keeps its `ticket-update` block (the person's decision).
- Tools → `list_tickets`, `create_ticket`, `update_ticket` (title, its type's texts, status), `launch_ticket`; no delete, no type switch, size, files nor due date (the person's decision for delete; the rest is what was asked).
- Status moves → « À trier » and « Accepté » only for a ticket never handed (a handed one moved there would stall nowhere and refuse every relaunch), « Archivé » from any status but « Livré »; « En cours », « Prêt à merger », « Livré » stay Selo Ops' (a move there would claim a launch or a landing).
- Bugs → the agent's move counts as the person's hand-set status: BR-05 then stops moving that ticket until it is launched again, the bug file never written (the rule BR-05 and BR-07 already have, no new path).
- History → its moves and edits as anyone's: the history names no author, only a research's edit carries its research (BR-16), which stays a research's.

## Technical defaults
- Routes → `GET /v1/agent-tools/list_tickets`, `POST /v1/agent-tools/{create_ticket|update_ticket|launch_ticket}`, rows of `AGENT_TOOLS`, each calling the tickets service as its route does; the catalogue becomes per caller: the eight orchestrator tools to a recorded orchestrator, plus the four ticket tools when it resolves to a recorded dev agent; every existing route unchanged.
- Caller's project → the project whose recorded dev agent the caller is (itself or a predecessor); the tools take no `projectId`, so another project's tickets are out of reach; any other caller `403 not_dev_agent` (body validated first, as the other tools).
- `list_tickets` → no filter (the route has none); per ticket `id, type, status, title, fields, dueDate, stall, handedAt, sessionId`.
- `create_ticket` → strict `{type, title, fields?, status?: new|accepted}`, `intake` manual; `update_ticket` → strict `{ticketId, title?, fields?, status?: new|accepted|archived}`, at least one key, a field outside its type's fiche `400 field_outside_fiche` (BR-16's check), a handed ticket to « À trier »/« Accepté » or a landed one anywhere `409 status_not_allowed`; `launch_ticket` → `{ticketId, launch?}` as the route's body, its `409`s as the route.
- Prompt → one bullet in `DEV_AGENT_RULES`, naming the four tools by short name; `.claude/rules/api/agent-tools.md` gains the ticket tools.

### Decided during build
- A landed ticket → `landed` set or status « Livré », either refusing every move (BR-23 names both).
- Where BR-23 is checked → a guard `tickets.update` runs on the ticket as read in its one-step write, so that no write slips between check and move; the person's `PATCH` and the research's update unchanged.
- `field_outside_fiche` → `400` for the tool, as the delta says; a research's update keeps its `422`.
- A status sent equal to the current one → still a status set by hand, as the person's `PATCH` does.
- Prompt bullet → before the last rule (« never do project work yourself »), the neighbours unchanged.
- Review 1 → the ticket tools act only on what `list_tickets` gives: a handed work naming a `ticketProjectId` is that project's ticket, never touched with `update_ticket` or `launch_ticket` (else the agent moves its own project's same-numbered ticket).
- Review 2 → a ticket not launched yet starts only through `launch_ticket`, never by a `launch_child` before it; a handed work event, whoever launched it, starts as the handed-work rule says, never through `launch_ticket` (the old wording contradicted the event's `launch_child` with `ticketId`).
- Review 3 → `launch_ticket` answers the ticket plus `handedToProjectId`, the other project whose dev agent got a bug's fix (else null), and the prompt has the agent tell the person which one has it; the person's launch route answers the ticket as before (the agent had no way to know the target).
- Review 4 → `create_ticket` checks its type's fiche as `update_ticket` (`400 field_outside_fiche`), the tool only; the person's `POST` unchanged.
- Review 5 → `create_ticket`, `update_ticket` and `launch_ticket` document `503 tickets_unreadable` and `500 tickets_write_failed`; `api/openapi.json` and `web/src/api/schema.d.ts` regenerated.
- Review 6-10 → tests added: a status equal to the current one, a ready ticket with `landed` set refused, a never-handed archived ticket back to « Accepté », a replayed move recorded once, a ready ticket not landed archived.

## Stages
1. api — `feat(ticket-tools): api — ticket tools for a project's dev agent`

## Tests
- api: catalogue holds the ticket tools for a dev agent and through a predecessor's id, not for a plain orchestrator nor a child; each ticket route `403 not_dev_agent` for a plain orchestrator, a child, no header; `list_tickets` serves its own project's tickets only; `create_ticket` creates with the next number and a « created » history; `update_ticket` edits title and fiche, `400 field_outside_fiche`, moves a never-handed ticket to « Accepté » set by hand (an idea becoming a dev), archives a handed one, refuses « En cours », « Prêt à merger », « Livré » (`400`), a handed ticket to « Accepté » and a landed one (`409`), the handed ticket still relaunchable; a bug-list ticket the agent archived is not moved back by its bug; `launch_ticket` hands the ticket (« En cours », a handed event to the dev agent), `409 already_launched`; prompt test names the four tools and the launch rule.

## Progress
- Dirty at start: .planning/mockups/2026-12-07-life-space.html, .planning/mockups/2026-12-10-code-context-panel.html, .planning/mockups/2026-12-10-project-workspace.html, .planning/tickets.json, .planning/todo.md
- [x] Stage 1 — api · files: api/src/features/agent-tools/agent-tools.schema.ts, api/src/features/agent-tools/agent-tools.service.ts, api/src/features/agent-tools/agent-tools.routes.ts, api/src/features/tickets/tickets.service.ts, api/src/features/launches/launches.prompt.ts, api/src/app.ts, api/test/agent-tools/agent-tools.routes.test.ts, api/test/launches/launches.prompt.test.ts, api/openapi.json, .claude/rules/api/agent-tools.md, api/src/features/tickets/tickets.routes.ts, web/src/api/schema.d.ts
- [x] Review
- [-] Browser test: not run (no front change)
- [x] Spec merged

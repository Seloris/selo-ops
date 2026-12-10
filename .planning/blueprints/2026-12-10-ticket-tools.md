# Ticket tools

Pages: none · Domain: `ticket`, `dev-agent` · Components: `api`

## Spec delta
- ticket + BR-22 — A project's dev agent (`dev-agent` BR-01, its predecessors standing for it as `session` BR-73 says) gets, beside its orchestrator tools (`session` BR-73), four tools on the tickets of the project it is recorded for, and of no other: list them (number, type, status, title, fiche, due date, stall, handed or not), create one (BR-02, in « À trier » or « Accepté »), edit one (its title, its type's texts, its status as BR-23 says) and launch one (BR-06, with launch choices as the person's); no tool deletes a ticket or writes the bug list, and any other session (a plain orchestrator, a child, a research, the bug monitor, a free session) gets none of them and is refused on them, so that a project's tickets are managed by its own dev agent alone.
- ticket + BR-23 — The dev agent moves a ticket to « À trier » or « Accepté » only while it was never handed (BR-06), and to « Archivé » from any status but « Livré », a landed ticket keeping its status; its move is a status set by hand (BR-07), so that the links no longer move it until it is launched again and a bug of the bug list no longer moves its ticket (BR-05), the bug's own status left as the bug monitor and Selo Ops write it; « En cours » comes only from a launch, « Prêt à merger » and « Livré » only from its work's landing and the changelog (BR-07), a move to them refused, so that a ticket's status never claims a launch or a landing that did not happen; an idea it accepts out of triage becomes a dev (BR-17), and the history (BR-09) keeps its moves and edits as anyone's, naming no author.
- dev-agent ~ BR-03 — « Its instructions are the orchestrator instructions (`session` BR-39) and six rules: » → « Its instructions are the orchestrator instructions (`session` BR-39), the rule of its ticket tools (BR-16) and six rules: »
- dev-agent + BR-16 — Its instructions say to use its ticket tools (`ticket` BR-22) on the person's request about a ticket, and to keep a ticket's status true when a work it follows changes state (a work dropped: « Archivé »), never deciding a business question in the person's place; a ticket's work starts only through its launch tool, never as a child of its own, and after that launch it starts nothing until the work comes back as a handed work (BR-10), so that the ticket records the session at work on it (`ticket` BR-06, BR-11) and the work starts once.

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

## Stages
1. api — `feat(ticket-tools): api — ticket tools for a project's dev agent`

## Tests
- api: catalogue holds the ticket tools for a dev agent and through a predecessor's id, not for a plain orchestrator nor a child; each ticket route `403 not_dev_agent` for a plain orchestrator, a child, no header; `list_tickets` serves its own project's tickets only; `create_ticket` creates with the next number and a « created » history; `update_ticket` edits title and fiche, `400 field_outside_fiche`, moves a never-handed ticket to « Accepté » set by hand (an idea becoming a dev), archives a handed one, refuses « En cours », « Prêt à merger », « Livré » (`400`), a handed ticket to « Accepté » and a landed one (`409`), the handed ticket still relaunchable; a bug-list ticket the agent archived is not moved back by its bug; `launch_ticket` hands the ticket (« En cours », a handed event to the dev agent), `409 already_launched`; prompt test names the four tools and the launch rule.

## Progress
- [ ] Stage 1 — api
- [ ] Review
- [ ] Spec merged

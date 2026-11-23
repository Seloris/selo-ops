# Ticket session link

Pages: `sessions-live`, `workbench` · Domain: `ticket` · Components: `web`

## Spec delta
- ticket + BR-11 — A session is linked to a ticket when the ticket recorded it: its dev session (BR-06), its research (BR-10), and those of its earlier launches its history keeps (BR-09); a session several tickets recorded is linked to the one that recorded it last.
- sessions-live + FR-145 — The centre of a session linked to a ticket (`ticket` BR-11) shows at its top, under the « Récap » card when it has one (FR-116) and above the state's badge (FR-19), « Ticket #{n} » with the ticket's type and title, a click opening that ticket's detail in its project's Dashboard Projet (`workbench` FR-48); a session linked to no ticket, or whose project's tickets cannot be read, shows nothing there.
- workbench + FR-52 — Under the head of a ticket's detail (FR-48), above the track of its statuses, « Sessions » lists every session linked to the ticket (`ticket` BR-11), newest first, each with its state's dot and label as Sessions live shows them (`sessions-live` FR-10), its name else its request cut to one line, and « Recherche » on a research, a click opening it in Sessions live; a session the export no longer lists reads « Session introuvable dans l'export », not clickable; a ticket linked to no session shows nothing there.
- workbench ~ FR-49 — « then « Liens »: the text typed in Auto, the dev session (opened in Sessions live) and the PR's worktree or commit; » → « then « Liens »: the text typed in Auto and the PR's worktree or commit; »

## Business decisions
- Which sessions does a ticket show? → Every session it recorded: dev, research, and earlier launches from its history (the request says « session(s) »; how they get linked stays as it is).
- Where in the session's detail? → Top of the centre, under the « Récap » card, above the state's badge (seen first without hiding the work's recap).
- Where in the ticket's detail? → Under its head, above the track; « Liens » drops its dev session line (each fact once).
- A linked session the export no longer lists? → Shown greyed, « Session introuvable dans l'export », not clickable (as `workbench` FR-05 does).

## Technical defaults
- No API change: the session's detail reads its project's tickets query (the Dashboard Projet's, same cache, only while a detail is open); the ticket's detail reads the sessions' query it already reads.
- The links resolved by one pure helper of `workbench` (ticket of a session, sessions of a ticket), from `sessionId`, `researchSessionId` and the history's `session` and `research` events.
- Opening a ticket: the Dashboard Projet's address with `?ticket={n}` on the board, through `useOpenWorkbench` given the ticket; beside the session as `sessions-live` FR-123 lays it out.
- The new cross-feature imports (sessions → `useTicketsQuery`, workbench → `sessionText.ts`' state and request texts, `StatusDot`) listed in web's `CLAUDE.md` « Across features ».

### Decided during build
- When did a ticket record a session no history event dates (older data)? → The dev session at its hand-over, else at the ticket's creation; the research at the ticket's creation (the only dates the ticket keeps; BR-11's « last to record » needs one).
- The state's dot and label of a ticket's session? → The sessions' `StateLabel` component (the dot and label of `sessions-live` FR-10 in one), not `sessionText.ts`' texts with `StatusDot` (the same rendering, no copy).
- The ticket's « Sessions » while the sessions are not read yet? → Hidden until read (no session reads « Session introuvable dans l'export » for a moment).
- A session with a ticket and no « Récap » card? → « Ticket #{n} » takes the top row, the fullscreen and close buttons beside it, as the « Récap » card does (FR-116's layout).
- `useTicketsQuery` given no project? → Takes `null` and reads nothing (`enabled`), so the sessions page reads the tickets only while a detail is open on a known project.

## Stages
1. web — `feat(ticket-session-link): web — a session shows its ticket, a ticket its sessions`

## Tests
- web: the helper: dev session, research session, an earlier launch's session, no link, newest first without duplicates, the last ticket to record a session wins.
- api, desktop: none (untouched).
- browser: a session handed from a ticket shows « Ticket #{n} », its click opens the ticket's detail; that ticket's « Sessions » opens the session back; a ticket with no session shows no block; at 1440, 800 and 390 px.

## Progress
- [x] Stage 1 — web · files: web/src/features/workbench/ui/ticketSessions.ts, web/src/features/workbench/ui/ticketSessions.test.ts, web/src/features/workbench/ui/TicketParts.tsx, web/src/features/workbench/ui/TicketDetail.tsx, web/src/features/workbench/ui/Tickets.module.css, web/src/features/workbench/data/useTickets.ts, web/src/features/workbench/data/useOpenWorkbench.ts, web/src/features/workbench/pages/WorkbenchModal.tsx, web/src/features/sessions/ui/SessionDetail.tsx, web/src/features/sessions/ui/SessionDetail.module.css, web/src/features/sessions/pages/SessionsLivePage.tsx, web/src/shared/lib/i18n/fr.json, web/CLAUDE.md
- [x] Review
- [x] Browser test — demo, tickets linked in the demo's tickets.json for the test: « Ticket #4 » stacked under the « Récap » card, « Ticket #2 » alone on the top row, a click opens the ticket's detail; a ticket's « Sessions » newest first, a gone research greyed and not clickable, a click opens the session; no block on a ticket with no session; 1440, 800, 390 px (fixed: long session titles widened the ticket's detail at 390 px)
- [x] Spec merged

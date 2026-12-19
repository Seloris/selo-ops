# Four steps, the same on a ticket and on its session

Pages: `workbench`, `sessions-live` · Domain: `session`, `ticket` · Components: `api`, `web`

Ticket #259, lot 2 of 4, on top of `ticket-session-sync` (lot 1, built on this worktree, not landed). A work goes « Cadrage », « Construction », « Review », « Mergé », read from its session and shown the same on its ticket and in Sessions live; « Prêt à merger » goes. Out of scope: the review itself (« Envoyer 1 correction », « Valider et merger », the code to comment, lot 3), the project's choice « Fonctionnel » / « Fonctionnel + dev » and « Réflexion » (lot 4), the selo plugin.

## Spec delta
- session + BR-91 — A development session (`ticket` BR-27) is at one of four steps of its work: « Cadrage » from its launch while it frames it (its lane `blueprint`, or `pilot` before its lane is chosen, until its blueprint is committed; a grill or a mockup running), « Construction » once it builds (a fastlane, a build, a blueprint committed; any other development session from its launch), « Review » while its work's landing entry (`project` BR-07) waits in the File de merge, whatever its tag (`project` BR-17), and « Mergé » once that work landed (`project` BR-11) or, committed on the base branch, its job is done; a step is never left backwards but by BR-92, so that the person reads where the work stands, not what the session does this second.
- session + BR-92 — A session that works again after its work reached « Review » (a correction sent from its ticket, `ticket` BR-29, a reply from Sessions live, the dev agent's, a session attached in its place, `ticket` BR-27) is back in « Construction », its ticket with it, read « Construction · {n}e passage », {n} counting its returns from « Review » plus one, kept until it is merged; the landing entry its session registers again replaces the one waiting (`project` BR-07), so that a correction never lands the work as it was before it.
- ticket ~ BR-07 — « « En cours » once handed (BR-06) or once a session is attached to it (BR-27, BR-28), « Prêt à merger » while a landing entry (`project` BR-07) holding its work (BR-18) waits, » → « its session's step (`session` BR-91, BR-92) once handed (BR-06) or once a session is attached to it (BR-27, BR-28), « Cadrage » while handed with no session started yet, « Review » while a landing entry (`project` BR-07) holding its work (BR-18) waits and its session does not work again (`session` BR-92), »
- ticket ~ BR-25 — « reads « Prêt à merger » while a work of its children waits in a landing entry, « En cours » while none waits, » → « reads « Cadrage » until its first child starts, « Construction » while a child or the orchestrator is at work, « Review » while a work of its children waits in a landing entry and none of them is at work, »
- ticket ~ BR-29 — « and asks first for « En cours », which launches it (BR-06), » → « and asks first for « Cadrage » or « Construction », which launch it (BR-06), its work starting in « Cadrage », »
- ticket ~ BR-29 — « (refused while it reads « Prêt à merger », its queue entry removed first) » → « (refused while its work waits in the File de merge, its queue entry removed first) »
- ticket ~ BR-29 — « and to « En cours » while it stalls by its relaunch (BR-15, BR-25); « Prêt à merger » and every other move are refused with their reason (« Prêt à merger suit la File de merge : sa session y enregistre son travail. ») » → « to « Cadrage » or « Construction » while it stalls by its relaunch (BR-15, BR-25), and from « Review » to « Construction » by « Envoyer la correction », the text typed in the question (2000 characters at most) sent to its session as a reply (`session` BR-28, BR-92), refused with its reason while the session takes none; « Review », « Cadrage » and every other move are refused with their reason (« L'étape suit sa session : elle y passe d'elle-même. ») »
- workbench ~ FR-42 — « in six columns, « À trier », « Accepté », « En cours », « Prêt à merger », « Livré » and « Archivé » (`ticket` BR-07) » → « in six columns, « À trier », « À lancer », « Cadrage », « Construction », « Review » and « Mergé », then « Archivé » (`ticket` BR-07) »
- workbench ~ FR-42 — « its session's state badge (`sessions-live` FR-10) and since when while « En cours », » → « its session's state badge (`sessions-live` FR-10) and since when while in « Cadrage » or « Construction », « {n}e passage » once back from « Review » (`session` BR-92), »
- workbench ~ FR-42 — « and worktree while « Prêt à merger », » → « and worktree while in « Review », »
- workbench ~ FR-48 — « the track of its first five statuses » → « the track of its work's four steps (`session` BR-91), those done checked, its current one marked, « Construction · {n}e passage » once back from « Review » (`session` BR-92), none for an idea or a ticket not launched »
- sessions-live ~ FR-214 — « « #{n} · {statut} », its ticket's status as the board computes it (`ticket` BR-07) » → « « #{n} · {étape} », its ticket's step or status as the board computes it (`ticket` BR-07) »
- ticket ~ BR-23 — « without the question, a move BR-29 refuses refused with its reason; » → « without the question, a move BR-29 refuses refused with its reason, a correction from « Review » included, the dev agent replying to its session itself; »
- sessions-live + FR-215 — Under a development session's head (FR-19), the four steps of its work (`session` BR-91) as its ticket's detail shows them (`workbench` FR-48), those done checked, its current one marked, « Construction · {n}e passage » once back from « Review » (`session` BR-92), on one line that wraps below 640 px; a plain question, a research, a recette, an agent or a landing session shows none.
- workbench ~ FR-01 — « {n} counting its cards neither « Livré » nor « Archivé » » → « {n} counting its cards neither « Mergé » nor « Archivé » »
- workbench ~ FR-58 — « (« Livré », the « File de merge », a PR's diff) » → « (« Mergé », the « File de merge », a PR's diff) »
- workbench ~ FR-42 — « its version and date once « Livré »; « Livré » shows its newest three » → « its version and date once « Mergé »; « Mergé » shows its newest three »
- workbench ~ FR-43 — « each with the count of its cards neither « Livré » nor « Archivé » » → « each with the count of its cards neither « Mergé » nor « Archivé » »
- workbench ~ FR-44 — « at once between « À trier », « Accepté » and « Archivé » for a ticket no session is attached to, an idea dragged from « À trier » to « Accepté » becoming a dev » → « at once between « À trier », « À lancer » and « Archivé » for a ticket no session is attached to, an idea dragged from « À trier » to « À lancer » becoming a dev »
- workbench ~ FR-46 — « (the « + » of « À trier » and « Accepté », » → « (the « + » of « À trier » and « À lancer », »
- workbench ~ FR-48 — « a « Dev · Accepté » ticket (`ticket` BR-09 keeping it), as the menu's « Accepté » does » → « a « Dev · À lancer » ticket (`ticket` BR-09 keeping it), as the menu's « À lancer » does »
- workbench ~ FR-56 — « « À trier » and « Livré » each fold » → « « À trier » and « Mergé » each fold »
- workbench ~ FR-73 — « « Archiver les livrés », in « Livré »'s header while it holds a ticket, asks « Archiver {n} ticket(s) livré(s) ? » » → « « Archiver les mergés », in « Mergé »'s header while it holds a ticket, asks « Archiver {n} ticket(s) mergé(s) ? » »
- workbench ~ FR-73 — « every ticket « Livré » of the project moves » → « every ticket « Mergé » of the project moves »
- workbench ~ FR-68 — « shows on its card, while « En cours », « orchestrateur » → « shows on its card, while in « Cadrage » or « Construction », « orchestrateur »
- workbench ~ FR-27 — « A « Livré » card shows » → « A « Mergé » card shows »
- ticket ~ BR-04 — « a to-do item as « Dev · Accepté », « En cours » once launched » → « a to-do item as « Dev · À lancer », « Construction » once launched »
- ticket ~ BR-05 — « « lancé » to « En cours », « corrigé » to « Livré » » → « « lancé » to « Construction », « corrigé » to « Mergé » »
- ticket ~ BR-06 — « the ticket then reads « En cours » and records » → « the ticket then reads « Cadrage » and records »
- ticket ~ BR-07 — « « Livré » once its work is in the changelog » → « « Mergé » once its work is in the changelog »
- ticket ~ BR-07 — « among « À trier », « Accepté » and « Archivé », » → « among « À trier », « À lancer » and « Archivé », »
- ticket ~ BR-15 — « its work not landed, not « Livré », stalls » → « its work not landed, not « Mergé », stalls »
- ticket ~ BR-17 — « (moved from « À trier » to « Accepté », » → « (moved from « À trier » to « À lancer », »
- ticket ~ BR-17 — « created in « Accepté » or moved anywhere else; the ideas already « Accepté », « En cours » or further » → « created in « À lancer » or moved anywhere else; the ideas already « À lancer », « Cadrage » or further »
- ticket ~ BR-18 — « neither landed, « Livré » nor « Archivé » » → « neither landed, « Mergé » nor « Archivé » »
- ticket ~ BR-21 — « the ticket is neither « Livré » nor « Archivé » » → « the ticket is neither « Mergé » nor « Archivé » »
- ticket ~ BR-22 — « those neither « Livré » nor « Archivé » unless » → « those neither « Mergé » nor « Archivé » unless »
- ticket ~ BR-22 — « (BR-02, in « À trier » or « Accepté », » → « (BR-02, in « À trier » or « À lancer », »
- ticket ~ BR-24 — « the ticket « En cours », an idea » → « the ticket in « Cadrage », an idea »
- ticket ~ BR-25 — « and « Livré » once its children's works » → « and « Mergé » once its children's works »
- ticket ~ BR-25 — « a child it starts later taking the ticket back to « En cours » » → « a child it starts later taking the ticket back to « Construction » »
- ticket ~ BR-27 — « a ticket of its project neither « Livré » nor « Archivé » » → « a ticket of its project neither « Mergé » nor « Archivé » »
- ticket ~ BR-28 — « on the ticket neither « Livré » nor « Archivé » » → « on the ticket neither « Mergé » nor « Archivé » »
- ticket ~ BR-29 — « moves at once between « À trier », « Accepté » and « Archivé » (BR-17) » → « moves at once between « À trier », « À lancer » and « Archivé » (BR-17) »
- ticket ~ BR-29 — « or « Livré », which marks it delivered » → « or « Mergé », which marks it delivered »
- ticket ~ BR-29 — « goes back to « À trier » or « Accepté » by » → « goes back to « À trier » or « À lancer » by »
- ticket ~ BR-29 — « to « Livré », not landed, by » → « to « Mergé », not landed, by »
- ticket ~ BR-30 — « a ticket « Livré » with neither landing commit » → « a ticket « Mergé » with neither landing commit »
- ticket ~ BR-30 — « which puts it back in « Accepté », not launched » → « which puts it back in « À lancer », not launched »
- project ~ BR-14 — « and in « Livré » (`workbench` FR-42, FR-27) » → « and in « Mergé » (`workbench` FR-42, FR-27) »
- project ~ BR-15 — « the project's facts, « Livré » (`workbench` FR-42, FR-27) » → « the project's facts, « Mergé » (`workbench` FR-42, FR-27) »

## Mockup
[The steps on a ticket and its session, « Construction · 2e passage », the board by step](../mockups/2026-12-17-ticket-session-flow.html#dashboard)

## Business decisions
- Columns → « À trier », « À lancer » (the stored « Accepté »), « Cadrage », « Construction », « Review », « Mergé » (the stored « Livré »); « Archivé » stays the folded strip at the right; « Livré sans merge » stays a badge in « Mergé ».
- « Review » in this lot → the work's landing entry waiting in the File de merge, its tag kept (« Prêt », « Merging… », « Échec »…); lot 3 adds the review before the merge in the same column.
- A correction → a drag (or the detail's menu) from « Review » to « Construction » asks for its text and sends it to the session; a reply from Sessions live counts too; the passage count lives with the session, read by its ticket.
- Existing « Prêt à merger » → no rewrite of any `tickets.json`: a stored `ready` reads from its session as lot 1 already does, « À lancer » when no session is attached; `ready` is refused as a new status (routes, dev agent) with its reason.
- Names → « Accepté » reads « À lancer », « Livré » « Mergé », the ticket's « En cours » its step and « Prêt à merger » « Review » in every sheet; the build adds a `~` line per mention it changes (`ticket`, `workbench`, `project`, `sessions-live`, the glossary row), under `### Decided during build`.

### Decided during build
- The dev agent's move from « Review » to « Construction » → refused `move_needs_choice`: a correction carries its text, the dev agent replies to its session itself (`ticket` ~BR-23).
- A correction sent → the ticket and its session back in « Construction » at once, one more passage, before its new run shows; a second one meanwhile answers the ticket as it is (a replay), nothing sent twice.
- A launched ticket whose session the export does not show yet → « Cadrage », as one with no session yet; a ticket whose entry left the File de merge with no new run of its session → « Construction » (its stall), its session's step kept at « Review ».
- An orchestrator's ticket → no passage count (always its first): its children come and go, BR-92 counts one session's returns.
- A session committed on the base checkout, « Job done », nothing waiting → « Mergé » and no stall, its ticket not stored as landed (no landing commit to record).
- A stored `in_progress` never launched (a bug of the bug list « lancé », BR-05) → « Construction »; a stored `ready` never launched → « À lancer ».
- The names in the sheets → a `~` line per mention changed (« À lancer », « Mergé », the steps in place of the ticket's « En cours »); `sessions-live` FR-105's « Prêt à merger » is a session's landing entry, not the ticket's column: kept. The `ticket` glossary row `statut` takes no delta line (the delta has no glossary form): rewritten by hand at the merge, « À trier » (`new`), « À lancer » (`accepted`), « Cadrage » (`framing`), « Construction » (`building`), « Review » (`review`), « Mergé » (`done`), « Archivé » (`archived`), `in_progress` and `ready` read from the session.
- The current step's colour → the session's working blue for « Cadrage », « Construction » and « Review », green for « Mergé », never the mockup's amber: in this lot nothing in « Review » waits on the person (the File de merge, its « Merge automatique »); lot 3's review brings it.
- « {n}e passage » on a card → a neutral tag, in « Construction » and in « Review » again, gone once « Mergé ».
- A correction's question → the move's « Déplacer #{n} vers « Construction » ? » with its text field (2000 characters), « Envoyer la correction » disabled while empty, its toast « #{n} : correction envoyée à sa session »; an orchestrator's ticket or one with no session gets the step's refusal instead.
- Sessions live's steps → only on the ticket's own session (its `sessionId`), under the meta line; a research, a landing or a child of an orchestrator linked to the ticket shows none.
- The history keeps `in_progress` and `ready` written before → read « En cours » and « Prêt à merger », as they were then.

## Technical defaults
- Step → computed by the api from the export (the run's flow, skill and step, the project's blueprints' state, the landing entries, the landed works), never by the web; the stored statuses unchanged (`new`, `accepted`, `done`, `archived` and lot 1's marks), the read ones `framing`, `building`, `review` replacing `in_progress` and `ready` in the contracts.
- Passages → kept per session in Selo Ops' data (the step reached and its returns from « Review »), updated where lot 1 attaches sessions (the watch's tick and each board read), since the export forgets a landed or replaced entry.
- Moves → lot 1's `POST …/tickets/{n}/move` takes the new columns and an action `correct` with its text; new refusal codes `step_follows_session`, `status_retired`; the dev agent's `update_ticket` and `list_tickets` take the new names.
- Web → one pure step helper shared by the card, the detail and Sessions live, so that both sides read the same step; the column folds and their kept state move from « Livré » to « Mergé ».
- Demo → one ticket per step, one in « Construction · 2e passage », a session of each with its track.

### Decided during build
- Steps table → `session_steps` (session, step, returns, the run that reached « Review », since when); a return is a new main run id after « Review »; « Review » again only for an entry ready after that return.
- Blueprint committed → its file no longer « draft » in any checkout's export, matched by its file name.
- The step travels on the ticket (`status`, `passage`): Sessions live reads its session's ticket, no step on the `Session` contract.
- A stop refused while its work waits keeps `ready_follows_queue`, read on the entry waiting (`landingWorktree`), no longer on the status.
- A correction's text sent as typed, no prefix; its history a `status` event `review` → `building`, reason `corrected`.
- The names' `~` lines (« À lancer », « Mergé », « Review », the steps in place of « En cours ») → with stage 2, where the labels change.
- « Mergé » on the base branch (review) → only for a session past « Cadrage » whose run is not a blueprint, a grill or a mockup: a framing lane commits its blueprint on the base branch before any build.
- « Mergé » by its session's step (review) → one read (`isMergedRead`) for « Archiver les mergés » and the sessions waiting to attach; `list_tickets` and « En retard » already read the status as the board does.
- A new history event (review) → the step it reads, « Cadrage » at a launch or a ticket created with its session, « Construction » at an attach or a child reopening it; the stored status stays `in_progress`.
- A session attached in place of one in « Construction » (review) → « Construction », its count kept, never back to « Cadrage ».
- `list_tickets` given `in_progress` or `ready` (review) → read as the steps they became (`framing`, `building`; `review`), no 400.
- A reply from Sessions live after « Review » (review, open point) → a return, as BR-92 says; counting only a code skill's run or a commit would leave a correction typed there unseen.
- The run a step reads (review) → the export's current run, else its newest main run by start, never its first: a run id flipping between reads counted a false return.

## Stages
1. api — `feat(ticket-session-flow): api — a work's four steps from its session, passages after Review, moves and corrections by step`
2. web — `feat(ticket-session-flow): web — board by step, the steps on a ticket and in Sessions live, a correction from Review`

## Tests
- api: each step from fixture runs (a blueprint lane before and after its blueprint commit, a pilot, a fastlane, a free session, an entry waiting with each tag, landed, a fastlane on the base branch job done); a session working again after « Review » → « Construction », passage 2 then 3, kept across a restart; an orchestrator's ticket by its children; a stored `ready` read from its session and as « À lancer »; `ready` refused; every BR-29 move by column, a correction sent, refused while the session takes no reply, a replay; the dev agent's moves.
- web: columns and phone chips, the step helper (each step, passage), the card's « {n}e passage », the detail's and Sessions live's track, the correction question and its refusals.
- browser: Dashboard Projet of the demo by step, a card in « Review » dragged to « Construction » with a correction; the same step on a card and in its session's detail; 1280 and 390 px.

Changelog: fragments-keep — at the build's end, one more French line in `.planning/changelog.d/ticket-session-sync.md` (`- Modifié — …`), lot 1's kept, no `VERSION` change.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [-] Browser test: not run (no browser reachable)
- [x] Spec merged

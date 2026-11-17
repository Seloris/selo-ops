# Bug feedback under the monitor

Pages: `sessions-live` · Domain: `bug-monitor`, `session` · Components: `api`, `web`

Root cause of the report: no defect. The « Bug » send on `a89086ba` was queued, delivered in the monitor's events prompt and analysed in the monitor's own turn (bug `20261117-213419-1` written), as BR-08 specifies; it leaves no session of its own, so nothing shows under the monitor. This work adds that sub-session.

## Spec delta
- bug-monitor ~ BR-08 — « On the person's « Faire un retour » « Bug » (`sessions-live` FR-99), for a session of the export other than the monitor, Selo Ops queues an analysis request (… and the person's text, none when left empty) with the monitor's events, sent in the same prompt as they are (BR-04), whatever the session's state and as many times as the person sends it; on it the monitor analyses that session as it does an event (BR-05), the person's text as its lead, so that a bug the person saw, in a session not « Job done » or one analysed before, reaches the bug list. » → « On the person's « Faire un retour » « Bug » (`sessions-live` FR-99), for a session of the export other than the monitor, while a monitor is recorded (BR-02), Selo Ops starts at once one analysis session through its launch (`session` BR-24), the recorded monitor named as its parent (`session` BR-38), in Selo Ops' checkout, in auto mode, no worktree, whatever the session's state and as many times as the person sends it: its first prompt « Retour bug sur la session {id} (« {name, else request} ») : » then the person's text, then the session's project, folder, request and recap as read then and BR-05's rules, so that it analyses that session as the monitor does an event, the person's text as its lead, writes only new entries to the bug list (BR-06), starts no session and commits nothing, and so that each retour shows as its own sub-session under the monitor in Sessions live; no monitor recorded yet refuses the send. »
- bug-monitor ~ BR-03 — « An event is a session of any project, other than the monitor and the sessions it went on from (BR-10), whose state enters « Job done » … » → « An event is a session of any project, other than the monitor, the sessions it went on from (BR-10) and the analysis sessions started for it (BR-08), whose state enters « Job done » … »
- session ~ BR-24 — « on « Faire un retour » « Autre » of a session (`sessions-live` FR-99), for an orchestrator, » → « on « Faire un retour » « Autre » or « Bug » of a session (`sessions-live` FR-99, `bug-monitor` BR-08), for an orchestrator, »
- session ~ BR-38 — « or because that session, an orchestrator (BR-39) or the bug monitor (`bug-monitor` BR-07) named itself in the launch as the parent; » → « or because that session, an orchestrator (BR-39) or the bug monitor (`bug-monitor` BR-07) named itself in the launch as the parent, or because the person's « Faire un retour » « Bug » started an analysis session, the recorded bug monitor named as its parent (`bug-monitor` BR-08); »
- sessions-live ~ FR-99 — « « Bug »: « Le moniteur de bugs lira cette session et notera ses bugs dans « Bugs ». », the field « Ce qui ne va pas (facultatif) », « Envoyer au moniteur »; sent (`bug-monitor` BR-08), the dialog closes with the toast « Envoyée au moniteur : ses bugs apparaîtront dans « Bugs » »; » → « « Bug »: « Une session d’analyse démarre sous le moniteur de bugs : elle lira cette session et notera ses bugs dans « Bugs ». », the field « Ce qui ne va pas (facultatif) », « Envoyer au moniteur »; sent (`bug-monitor` BR-08), the dialog closes with the toast « Analyse lancée sous le moniteur de bugs : ses bugs apparaîtront dans « Bugs » », and a send while no monitor is recorded is refused with « Le moniteur de bugs n’a pas encore démarré : réessaie dans un instant »; »

## Business decisions
- Who starts the sub-session? → Selo Ops, at once, on the send, the monitor named as parent (visible immediately, no wait for the monitor to be resumable, no long prompt for the monitor to JSON-escape; mirrors « Autre »).
- The sub-session's request → « Retour bug sur la session {id} (« {name, else request} ») : {text} », as « Autre »'s reference line (the row reads what the person sent, not the rules).
- No monitor recorded yet (starting) → the send is refused, never launched without parent (the person expects it under the monitor).
- Analysis sessions are no events of the monitor (else each one done would be analysed again, for nothing).

## Technical defaults
- The analysis queue path goes: `analyse()` launches instead of queueing; the monitor's prompt loses its « Analysis requests » section; an analysis item already queued in `bugMonitorState` parses as a plain event and is sent once as one (no migration).
- The analysis sessions' ids are kept in `bugMonitorState` (`analyses`, default `[]`), carried over on a `/clear` successor, to exclude them from events (shortcut: the list only grows; trim it if it ever matters).
- The rules steps 1 to 5 of the monitor's prompt are shared by its prompt and the analysis session's, the analysis prompt within `FIRST_PROMPT_MAX`.
- The route stays `POST /v1/sessions/:id/bug-analysis`, `204`; new refusal `409 bug_monitor_not_started`; a launch failure answers with the launch's own errors.
- `session` BR-40 (a done child archived) and BR-44 (a parent « En cours » while a child works) apply unchanged: the analysis session's launch names its parent.

### Decided during build
- The analysis session's launch title (its row's request until the export sees it, and its Remote Control name) → the request line, then a space and the person's text when there is one (one line, as « Autre »'s title carries the text).
- No project of the export holds Selo Ops' checkout → `404 checkout_not_found` before any launch, said « Le dépôt de Selo Ops n’est dans aucun projet : l’analyse ne peut pas y démarrer. » (rare: the monitor itself started there; never mistaken for the analysed session gone).
- The launch title is cut to the 2 000 characters the launch route takes.
- A launch Claude Code did not name (no session id) → nothing recorded in `analyses`, so that session could still count as an event (shortcut: rare, as for the monitor's own start; upgrade if seen).
- The analysis prompt's lead paragraph → in English, telling it to analyse as the monitor does, the person's text as its lead, to talk to the person in French; step 5 reads « start no session » instead of « start no session but the fixes Selo Ops sends you ».
- A failed start of the analysis session on the page (`claude_not_found`, `launch_failed`, `launch_timeout`) → « Autre »'s launch reasons, Claude Code's words after (the same failure, the same words).
- A sent « Bug » refreshes the sessions list at once (the sub-session shows without waiting for the 5 s refresh, as « Autre »'s launch does).

## Stages
1. api — `feat(bug-feedback-monitor): api — a « Bug » retour starts an analysis session under the monitor`
2. web — `feat(bug-feedback-monitor): web — « Bug » retour texts and refusal for the analysis session`

## Tests
- api: the send launches one session in Selo Ops' checkout, auto mode, the monitor as parent, its first prompt naming the session and the person's text; refused `409` with no monitor recorded; nothing queued in the monitor's events; an analysis session entering « Job done » is no event; the successor after a `/clear` keeps the exclusion; existing refusals (monitor itself, switches off, unknown session) unchanged.
- web: `bug_monitor_not_started` maps to its French reason; the hint and toast texts.
- browser: demo, « Faire un retour » › « Bug » on a session sends and shows the new toast at 1280 px and 390 px; the refusal reason under the button (demo's CLI mode off gives `cli_launch_off`).

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

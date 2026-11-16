# A launched session listed from its launch

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- session + BR-35 — A session Selo Ops launched (BR-24) whose session id the launch returned is listed from its launch until the export sees it: « Démarrage… » for the first 30 s, then « Bloquée au démarrage », so that a session stuck on a dialog of Claude Code's start, which neither the export nor Remote Control see, still shows; it leaves the list with no history once the export sees it (the export's session then takes its place), once a running process's status file names it (the session outside selo then takes its place, BR-12), once Selo Ops stops it (BR-26), or 1 h after its launch; in the order of urgency (BR-02), « Bloquée au démarrage » comes right after « Commit à valider » and « Démarrage… » right after « En cours ».
- session + BR-36 — A launched session not yet seen by the export (BR-35) holds its launch's project, folder, request and origin « CLI », and nothing the export gives; it has a screen (BR-34) and can be stopped (BR-26) through its launch's job id while it is listed; it can be neither archived, replied to nor opened in the desktop app.
- session ~ BR-01 — « its own data (archives, notes, session links, stops, flags, notification choices and registered devices) lives apart » → « its own data (archives, notes, session links, launches, stops, flags, notification choices and registered devices) lives apart »
- session ~ BR-22 — « a run with no flow reads « libre », and a session outside selo reads « hors selo » (BR-12). » → « a run with no flow reads « libre », a session outside selo reads « hors selo » (BR-12), and a launched session the export has not seen yet reads « lancement » (BR-35). »
- session ~ BR-04 — « … not archived, and « Attend ta réponse », « Attend ta permission », « Commit à valider » or « Arrêtée ». » → « … not archived, and « Attend ta réponse », « Attend ta permission », « Commit à valider », « Bloquée au démarrage » (BR-35) or « Arrêtée ». »
- sessions-live ~ FR-10 — « amber for « Attend ta réponse », « Attend ta permission » and « Commit à valider », … a pulsing blue dot for « En cours » (a blue no type of work and no other control uses), » → « amber for « Attend ta réponse », « Attend ta permission », « Commit à valider » and « Bloquée au démarrage », … a pulsing blue dot for « En cours » and « Démarrage… » (a blue no type of work and no other control uses), »
- sessions-live + FR-77 — A launched session not yet seen by the export (`session` BR-35, BR-36) shows in the list with the « CLI » tag, its launch's request, project and worktree tree, its age since its launch and, as type of work, « lancement »; its effort, permissions, tokens and usage read « — » and the rest the export gives is left out, as FR-30; what is awaited reads « Démarrage bloqué » with « Regarde l'Écran, réponds au PC ou arrête-la » once « Bloquée au démarrage », and whether it can be closed « Inconnu avant le démarrage »; its card and detail offer only « Arrêter » (FR-64, without confirmation) and « Écran » (FR-76).
- sessions-live + Non-goal: « Answering from the phone a dialog that blocks a launched session's start: Remote Control only opens once the session has started; the person answers at the PC or stops it. »

## Business decisions
- « Bloquée au démarrage » → amber, « à traiter », sorted with the states that wait on the person (it waits on the person at the PC).
- Delay before « Bloquée au démarrage » → 30 s after the launch (a background session starts in about 10 s).
- Lifetime of a launch the export never sees → until Selo Ops stops it, else 1 h after its launch, no history (as a session outside selo, `session` BR-12).
- Push notification on a blocked start → not in this work (noted in the ideas).
- Type of work of a launch row → « lancement », neutral like « hors selo » (the flow is only known from the export).

### Decided during build
- The toast of a launch's stop → « Session arrêtée » with « Elle quitte la liste : elle n'avait pas encore démarré. » (the usual hint says it stays « Arrêtée »).
- A note on a launch row → accepted by the API and kept once the export sees the session (a note is kept across runs, BR-21); the page offers none before (FR-77).
- A launch whose process a status file names but the export does not (a workspace without the selo plugin) → leaves the list, the session outside selo taking its place; BR-35 says so (otherwise the same session would show twice).

## Technical defaults
- Where the launch is kept → a new table of Selo Ops' own data, one row per launch (session id, job id, project, folder, request, launch time), written by the launch service beside the link it already saves; nothing kept when the launch returns no session id.
- The 30 s and 1 h → computed by the API from the launch time with the injected clock; the page reads the state as it reads any other (one new value each of `SESSION_STATES`).
- Stop of a launch row → the existing stop through Claude Code with the launch's job id; the row leaves at once (no stop record needed: the launch row is dropped on stop).
- Screen of a launch row → the existing screen reader on the launch's job id; the status-file check of BR-34 does not apply to it.

### Decided during build
- Launch row's contract → no new field: `state` `starting` / `start-blocked` and `flow` `launch` tell it; `canArchive`, `canReply` false, `canStop`, `hasScreen` true; its project is the export's project file of its folder (else the folder), like a session of the export.
- Seen, stopped or expired launches → deleted from the table by the next list or the stop; the stop is still kept in `session_stops`, tied to a `launch:{time}` run that no export run matches.
- Archive of a launch row → `409 launch_not_seen`; a reply → the existing `409 not_resumable`; trails, files and conversation stay `404` (the web never asks them for a launch row).
- Demo → its launcher answers a new session id, so a launch shows « Démarrage… » then « Bloquée au démarrage »; one launch stuck 200 s ago is seeded in selo-ops.

## Stages
1. api — `feat(launch-visible): api — a launched session listed from its launch until the export sees it`
2. web — `feat(launch-visible): web — « Démarrage… » and « Bloquée au démarrage » rows with screen and stop`

## Tests
- api: launch saves its row; listed « Démarrage… » under 30 s, « Bloquée au démarrage » past it, gone past 1 h; gone once the export has the session; stop drops it; screen reads its job's log without a status file; archive and reply refused; no row when the launch gave no session id.
- web: the two states' badge, colour and « à traiter » count; the awaited line; only « Arrêter » and « Écran » in card and detail; « lancement » type of work, « — » fields.
- browser: launch a session in the demo whose export never comes, watch « Démarrage… » turn « Bloquée au démarrage », unfold « Écran », stop it; at 1280 and 375 px.

## Progress
- [x] Stage 1 — api (committed in `ab3ab40`, the person's commit of the whole tree, with other works)
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged

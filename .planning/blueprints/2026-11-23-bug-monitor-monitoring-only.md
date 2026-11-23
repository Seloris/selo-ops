# Bug monitor monitoring only

Pages: `sessions-live`, `workbench` · Domain: `bug-monitor`, `dev-agent`, `session`, `app`, `ticket` · Components: `api`, `web`

Ticket #118: the bug monitor only watches the sessions done and notes their bugs, its listening switch (#71) its on and off; every bug's handling goes to Selo Ops' dev agent.

## Spec delta
- bug-monitor ~ BR-02 — « Selo Ops starts the monitor while « Lancer les sessions en CLI » is on (`settings` BR-05), its row's switch is on (BR-12) and none is recorded, only on the person's click on its row (`sessions-live` FR-103), their « Activer l’agent » or « Réinitialiser l’agent » (BR-12), a request that wakes it (BR-16), or while « Moniteur de bugs : écoute des sessions » is on (BR-03); » → « Selo Ops starts the monitor only while « Lancer les sessions en CLI » (`settings` BR-05) and « Moniteur de bugs : écoute des sessions » (BR-03) are on, its row's switch is on (BR-12) and none is recorded, on its own or on the person's click on its row (`sessions-live` FR-103), their « Activer l’agent » or « Réinitialiser l’agent » (BR-12); while the listening is off none of them starts one, the click with none recorded and « Activer l’agent » refused with « Active « Moniteur de bugs : écoute des sessions » dans Réglages »; »
- bug-monitor ~ BR-03 — « … and the analysis sessions started for it (BR-08), whose state … » → « … and the analysis sessions recorded under it, whose state … »
- bug-monitor ~ BR-04 — « … once no new event or fix request was queued for 30 seconds, … » → « … once no new event was queued for 30 seconds, … »
- bug-monitor ~ BR-07 — « The monitor and its analysis sessions start no session: a bug's fix, from « Lancer la correction » or « Lancer » (`bugs` FR-05, FR-11, `sessions-live` FR-107, `workbench` FR-48), an analysis session's « Oui » (BR-08) or a fix request the person sent the monitor, is handed to Selo Ops' own project's dev agent (`dev-agent` BR-10), which starts it at once as its child, so that the monitor only watches and records bugs. » → « The monitor only watches the sessions done and records their bugs: it takes no request and triages, fixes, hands on or starts nothing; a bug's fix, from « Lancer la correction » or « Lancer » (`bugs` FR-05, FR-11, `sessions-live` FR-107, `workbench` FR-48), and a « Faire un retour » « Bug » (`sessions-live` FR-99) go to Selo Ops' own project's dev agent as a work (`dev-agent` BR-10), which starts and follows it, so that every bug's handling lies with the dev agent. »
- bug-monitor - BR-08 — « On the person's « Faire un retour » « Bug » (`sessions-live` FR-99), … »
- bug-monitor ~ BR-12 — « … switched off, Selo Ops starts no monitor, queues no event, sends it nothing and refuses the requests that would wake it (BR-02, BR-03, BR-16), … » → « … switched off, Selo Ops starts no monitor, queues no event and sends it nothing (BR-02, BR-03), … »
- bug-monitor ~ BR-14 — « … no event nor fix request waiting for it (BR-04) … » → « … no event waiting for it (BR-04) … »
- bug-monitor - BR-15 — « A bug note (`workbench` FR-40) is an analysis session of BR-08 … »
- bug-monitor - BR-16 — « A request to the bug monitor … »
- bug-monitor - Non-goal: « A monitor that fixes anything itself, starts a fix the person did not ask for, or several monitors. »
- bug-monitor + Non-goal: « A monitor that takes requests, triages, fixes, hands on or starts anything, or several monitors. »
- sessions-live ~ FR-99 — « … « Bug »: « Une session d’analyse démarre sous le moniteur de bugs : elle lira cette session et notera ses bugs dans « Bugs ». », the field « Ce qui ne va pas (facultatif) », « Envoyer au moniteur »; sent (`bug-monitor` BR-08), the dialog closes with the toast « Analyse lancée sous le moniteur de bugs : ses bugs apparaîtront dans « Bugs » », the monitor started first when none is recorded (`bug-monitor` BR-16); while the monitor's row switch is off (FR-103) its send is disabled, « Active l’agent bug-monitor dans Sessions live » under it. … » → « … « Bug »: « L’agent dev de Selo Ops reçoit cette session et ton retour : il cherche le bug et lance sa correction. », the field « Ce qui ne va pas (facultatif) », « Confier à l’agent dev »; sent, Selo Ops' own project's dev agent gets it as a work (`dev-agent` BR-10), « Retour bug sur la session {id} (« {name, else request} ») : » then the person's text, then the session's project, folder, request and recap as read then, asking it to read that session through Selo Ops, find the bug of Selo Ops or selo it shows (`bug-monitor` BR-05's scope), reproduce it, then fix it, a defect of another project's own application left unfixed and said, and the dialog closes with the toast « Retour confié à l’agent dev : il lance la correction »; while Selo Ops' own project has no dev agent its send is disabled, « Démarre l’agent dev de Selo Ops ({projet}/dev dans Sessions live) pour lui confier un bug » under it. … »
- sessions-live ~ FR-102 — « … of an orchestrator (`session` BR-39), a dev agent (`dev-agent` BR-01) or the bug monitor (`bug-monitor` BR-01) included, not archived, … a dev agent or the bug monitor chosen in « Agent » (FR-108), … » → « … of an orchestrator (`session` BR-39), a dev agent (`dev-agent` BR-01) included, not archived, … a dev agent chosen in « Agent » (FR-108), … »
- sessions-live ~ FR-107 — « … and of an analysis session (`bug-monitor` BR-08), … » → « … and of an analysis session recorded under it (`bug-monitor` BR-03), … »
- sessions-live ~ FR-108 — « … each launch a session of its own, and, in Selo Ops' own project, « {projet}/bug-monitor » (`bug-monitor` BR-01), for the project « Dans » shows, … as its row does (`dev-agent` BR-06, `bug-monitor` BR-12), … » → « … each launch a session of its own, for the project « Dans » shows, … as its row does (`dev-agent` BR-06), … »
- workbench ~ FR-36 — « … « {projet}/recette » and, in Selo Ops' own project only (as FR-01 finds it), « {projet}/bug-monitor », each as its avatar in its own colour (`sessions-live` FR-109, FR-129, FR-98), the dev agent and the bug monitor greyed while off, … (FR-37 to FR-40); … » → « … « {projet}/recette », each as its avatar in its own colour (`sessions-live` FR-109, FR-129), the dev agent greyed while off, … (FR-37 to FR-39); … »
- workbench - FR-40 — « For « {projet}/bug-monitor », the option « Modèle » (FR-41), … »
- workbench - FR-50 — « In Selo Ops' own project only (as FR-01 finds it), a bug's detail offers « Analyser avec bug-monitor », … »
- app ~ FR-13 — « … « Le moniteur de bugs analyse chaque session « Job done » et note les bugs trouvés ; éteint, il ne travaille que sur demande » … » → « … « Le moniteur de bugs analyse chaque session « Job done » et note les bugs trouvés dans « Bugs » ; éteint, il ne fait rien » … »
- dev-agent ~ BR-10 — « … a thread (`sessions-live` FR-107), an analysis session's « Oui » or the bug monitor (`bug-monitor` BR-07), … » → « … a thread (`sessions-live` FR-107), a session's « Faire un retour » « Bug » (`sessions-live` FR-99), … »
- session ~ BR-24 — « … on « Faire un retour » « Autre » or « Bug » of a session (`sessions-live` FR-99, `bug-monitor` BR-08), … » → « … on « Faire un retour » « Autre » of a session (`sessions-live` FR-99), … »
- session ~ BR-38 — « … named it (`sessions-live` FR-102), or because the person's « Faire un retour » « Bug » or a bug note started an analysis session, the bug monitor named as its parent (`bug-monitor` BR-08, BR-15); … » → « … named it (`sessions-live` FR-102); … »
- session ~ BR-50 — « … an « Action suivante » in a new session, a « Bug » analysis session, a landing; … » → « … an « Action suivante » in a new session, a landing; … »
- session ~ BR-57 — « … the bug monitor and its analyses, `bug-monitor` BR-01, BR-08, BR-15) … » → « … the bug monitor, `bug-monitor` BR-01) … »

## Business decisions
- Where does « Faire un retour » « Bug » go? → A work for Selo Ops' own project's dev agent, whatever the session's project, refused without one; no bug list entry written (the bug list's scope and every fix lie in Selo Ops' checkout, `bug-monitor` BR-05, BR-06; a project's own bug has its multi-action « Bug »).
- The bug note, « Analyser avec bug-monitor », the monitor in « Agent » (launcher, « Nouvelle session ») and « Ajouter une sous-session » on it? → Dropped (they only existed to reach the monitor; a typed bug has the multi-action « Bug », a bug ticket « Lancer la correction »).
- Does the monitor start while listening is off? → No: the row click, « Activer l’agent » and the reset start none (a monitor that takes no request has nothing to do then).
- Which switch is its on and off? → Both kept as #71 left them: the listening in « Réglages » for its work, its row switch for its session (no migration, rows alike for every agent).
- Analysis sessions already started? → Kept under the monitor, with their thread's fix buttons, never events (no bug left without its button).

### Decided during build
- The click on the monitor's row while listening is off, one already recorded? → Opens the recorded one; only a start is refused `409 bug_monitor_not_listening` (the click starts nothing then; BR-02's « after » in the delta says « the click with none recorded »).
- « Activer » on a recorded, stopped monitor while listening is off? → The switch saved, the monitor left stopped, refused `409 bug_monitor_not_listening`, as when none is recorded (BR-02: nothing wakes it while listening is off).

## Technical defaults
- `POST /v1/bugs/notes`, `POST /v1/bugs/{id}/send`, the monitor's `analyse`, `note`, `queueFix`, its fix-request instructions and the analyses' prompts go; the bug send line of `technical-debt.md` goes (its debt paid).
- `POST /v1/sessions/{id}/bug-analysis` stays the retour's route: it builds the work server-side and hands it through the dev agent's `handOff` on Selo Ops' project (`202 {devAgentId}`, `409 no_dev_agent`, `404 checkout_not_found`, `422 is_bug_monitor`), no `origin` (no bug id yet).
- A stored `kind: "fix"` item of the monitor's queue still parses and is dropped unsent (as the dev agent's queue drops `land`).
- `wake` keeps its name, refuses `409 bug_monitor_not_listening` while listening is off; « Activer » saves the switch first, as with `cli_launch_off`; the reset archives and forgets, then starts only while listening.
- The monitor state's `analyses` stays, read only; `isBugAnalysis` served as now.
- The web reads FR-99's reason from Selo Ops' dev agent in `GET /v1/sessions`' `agents`; a launcher agent remembered as `bugMonitor` falls back to « {projet}/dev ».
- Rewritten at the merge, no delta grammar for them: `sessions-live`'s Non-goal « Acting on a session » « sends a session to the bug monitor (« Faire un retour » « Bug », FR-99) » → « hands a session's bug to Selo Ops' dev agent (« Faire un retour » « Bug », FR-99) »; `ticket`'s intro « FR-42 to FR-50 » → « FR-42 to FR-49 ».

### Decided during build
- Where does the retour's work get built? → `bugReporter` in `sessions.bugmonitor.ts` (it reuses the monitor's event lines), wired in `app.ts` with the dev agents' `handOff`; the monitor itself keeps no request method (BR-07).
- The bug list's `isBugMonitorOn`, named by the debt line paid? → Removed from `GET /v1/bugs` (no page reads it; it only gated the send).
- The CLI mode on a retour? → Not checked: the hand-off starts nothing, the dev agent's queue keeps the work while it cannot launch (as every hand-off).
- FR-99's disabled « Bug », when? → While the dev agent row of `GET /v1/sessions`' `agents` whose target is the bug list's `seloOpsProject` has no session; that project or its row unknown disables nothing, the send's `409 no_dev_agent` (same words) or `404 checkout_not_found` saying why (no guess on a list not read yet).
- Its `{projet}`? → The projects query's name of Selo Ops' project, « selo-ops » while unread (as `bugs.fix.noDevAgent` already words it).
- `409 bug_monitor_not_listening` on the row click and « Activer »? → The failure toast's hint « Active « Moniteur de bugs : écoute des sessions » dans Réglages », as `agent_disabled` is worded.
- The row click's toast, its API detail being English? → `launchFailureText` gives the page's words alone for `bug_monitor_not_listening`; the other launch codes keep Claude Code's detail after the reason.
- `launchCallOf`'s `parent`, left with no caller? → Removed, with its heredoc branch.
- `ticket`'s intro, `main` having added `workbench` FR-52 (a ticket's sessions) since the blueprint? → « FR-42 to FR-49, FR-52 » (the board's FRs as they stand after the sync; FR-50 retired).
- `bug-monitor` BR-05's « one the person's text points to (BR-08) », BR-08 retired? → Cites `sessions-live` FR-99 (the retour's text now reaches the dev agent within BR-05's scope; no dangling id).
- Sync conflicts with `main` (`ticket-session-link`, « Forcer pilot en fastlane »)? → Both kept: `main`'s new imports, i18n keys, `web/CLAUDE.md` cross-feature lines and `TicketDetail`'s FR-52 comment, minus this work's removed names (`bugAnalysisPromptOf`, `bugNotePromptOf`, `isBugMonitorOff`, the Dashboard Projet's `useBugsQuery`, `workbench` FR-50).

## Stages
1. api — `feat(bug-monitor-monitoring-only): api — monitor watches only, retour bug handed to the dev agent`
2. web — `feat(bug-monitor-monitoring-only): web — retour bug to the dev agent, monitor no longer a destination`

## Tests
- api: retour « Bug » queues a work on Selo Ops' dev agent with the session's reference and text, starts no session, `409 no_dev_agent` without one, `422` on the monitor; the notes and send routes answer 404; listening off: row click and « Activer » refused `bug_monitor_not_listening`, reset starts none; listening on: started, events queued and sent; a stored fix item dropped unsent; the monitor's instructions name no fix request.
- web: FR-99 « Bug » texts, its disabled reason without Selo Ops' dev agent; the launcher and « Nouvelle session » list no bug monitor, a remembered one falls back to dev; « Ajouter une sous-session » absent on the monitor; no « Analyser avec bug-monitor »; « Réglages »' new hint.
- browser: « Faire un retour » « Bug » on a session at 375 and 1280 px, its toast; the Dashboard Projet's launcher without the monitor; « Réglages ».

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

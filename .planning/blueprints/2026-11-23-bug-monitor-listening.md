# Bug monitor listening

Pages: `sessions-live`, `workbench` · Domain: `bug-monitor`, `settings`, `app` · Components: `api`, `web`

Ticket #71: the bug monitor becomes an agent woken on request, its listening to the sessions done a switch of its own.

## Spec delta
- bug-monitor ~ BR-02 — « Selo Ops starts the monitor while « Moniteur de bugs » and « Lancer les sessions en CLI » are both on (`settings` BR-05), its row's switch is on (BR-12) and none is recorded; switched off, the recorded monitor gets no events and stays as it is, and switched on again it is the same one; » → « Selo Ops starts the monitor while « Lancer les sessions en CLI » is on (`settings` BR-05), its row's switch is on (BR-12) and none is recorded, only on the person's click on its row (`sessions-live` FR-103), their « Activer l’agent » or « Réinitialiser l’agent » (BR-12), a request that wakes it (BR-16), or while « Moniteur de bugs : écoute des sessions » is on (BR-03); its row's switch off, the recorded monitor is sent nothing and stays as it is, and switched on again it is the same one; »
- bug-monitor ~ BR-03 — « … as Selo Ops' watch reads it (`app` FR-15) while « Moniteur de bugs » is on; … a state entered while Selo Ops is not running or the switch is off is no event; … » → « … as Selo Ops' watch reads it (`app` FR-15) while « Moniteur de bugs : écoute des sessions » (`settings` BR-05) and the monitor's row switch (BR-12) are both on; … a state entered while Selo Ops is not running or either switch is off is no event, the events kept before it went off still sent (BR-04); … »
- bug-monitor ~ BR-08 — « … while a monitor is recorded (BR-02), Selo Ops starts at once … no monitor recorded yet refuses the send. … » → « … while the monitor's row switch is on (BR-12), Selo Ops starts at once … with no monitor recorded, the monitor is woken first (BR-16). … »
- bug-monitor ~ BR-12 — « … switched off, it reads as « Moniteur de bugs » off (BR-02, BR-03: no start, no event, nothing sent) … » → « … switched off, Selo Ops starts no monitor, queues no event, sends it nothing and refuses the requests that would wake it (BR-02, BR-03, BR-16), « Moniteur de bugs : écoute des sessions » left as it is, … »
- bug-monitor ~ BR-14 — « … only while it is idle: … » → « … only while « Moniteur de bugs : écoute des sessions » is on (BR-03) and it is idle: … »
- bug-monitor ~ BR-15 — « refused while no monitor is recorded or « Moniteur de bugs » is off. » → « the monitor woken first when none is recorded (BR-16), refused while its row's switch is off (BR-12). »
- bug-monitor + BR-16 — A request to the bug monitor (a « Faire un retour » « Bug », BR-08, a bug note, BR-15, a fix request the person sends it, BR-04) wakes it: with none recorded, Selo Ops starts it as BR-02 says and serves the request once it is recorded, a failed start refusing the request with its reason; waking it never turns « Moniteur de bugs : écoute des sessions » on, so that the person uses the monitor on demand without it analysing every session done.
- settings ~ BR-05 — « « Lancer les sessions en CLI », « Moniteur de bugs » (`bug-monitor` BR-02), … » → « « Lancer les sessions en CLI », « Moniteur de bugs : écoute des sessions » (`bug-monitor` BR-03), … »
- app ~ FR-13 — « … then the switch « Moniteur de bugs » and « Une session de fond, toujours la même, analyse chaque session « Job done » et note les bugs trouvés ; parle-lui quand tu veux », disabled while the first is off (`settings` BR-05, `bug-monitor` BR-02), … » → « … then the switch « Moniteur de bugs : écoute des sessions » and « Le moniteur de bugs analyse chaque session « Job done » et note les bugs trouvés ; éteint, il ne travaille que sur demande », disabled while the first is off (`settings` BR-05, `bug-monitor` BR-03), … »
- sessions-live ~ FR-99 — « … and a send while no monitor is recorded is refused with « Le moniteur de bugs n’a pas encore démarré : réessaie dans un instant »; while « Moniteur de bugs » is off (`settings` BR-05) its send is disabled, « Active « Moniteur de bugs » dans Réglages » under it. … » → « … the monitor started first when none is recorded (`bug-monitor` BR-16); while the monitor's row switch is off (FR-103) its send is disabled, « Active l’agent bug-monitor dans Sessions live » under it. … »
- sessions-live ~ FR-103 — « … a click on the row opens its session in the detail (FR-18), starting the dev agent when it has none (`dev-agent` BR-02); … » → « … a click on the row opens its session in the detail (FR-18), starting the agent when it has none (`dev-agent` BR-02, `bug-monitor` BR-02); … »
- sessions-live ~ FR-108 — « … a greyed agent is inactive with FR-60's reasons while the CLI mode is off or unread, the bug monitor also while « Moniteur de bugs » is off (`settings` BR-05), « Active « Moniteur de bugs » dans Réglages » on hover. … » → « … a greyed agent is inactive with FR-60's reasons while the CLI mode is off or unread. … »
- workbench ~ FR-40 — « … ; also disabled while « Moniteur de bugs » is off, « Active « Moniteur de bugs » dans Réglages » on hover. » → « … ; the monitor started first when it has none (`bug-monitor` BR-16); also disabled while its row switch is off (`sessions-live` FR-103), « Active l’agent bug-monitor dans Sessions live » on hover. »

## Business decisions
- Where is the listening switch? → Réglages' « Moniteur de bugs » switch, renamed « Moniteur de bugs : écoute des sessions », kept where it is stored (an install listening today keeps listening; the row switch stays the agent's on/off).
- Does turning listening on start the monitor? → Yes, when none is recorded (its events need a recipient).
- A request with no monitor recorded? → Wakes it, then is served (was refused); the row switch off still refuses it.
- The daily or context fresh start (BR-14) with listening off? → Not run (no monitor started every day that nobody asked for).

### Decided during build
- The monitor's row line with no session (FR-103)? → « Clique pour le démarrer », as the dev agent's (it no longer starts on its own).
- An unnamed start's words (`bug_monitor_unnamed`)? → « Claude Code n’a pas nommé le moniteur de bugs qu’il démarrait : réessaie dans un instant ».

## Technical defaults
- The one `isBugMonitorOn` gate splits in four: an event queued while listening and row on (CLI off still queues); the watch starts one while listening, row and CLI on and none recorded; a recorded monitor is sent its queue while row and CLI on, whatever the listening; a request needs row and CLI on and wakes it.
- One shared monitor start for the watch, the row click, « Activer », the reset and the requests: one at a time, a concurrent caller awaits the same start instead of giving up.
- The person's reset starts the new monitor itself, as the dev agent's does, not left to the watch.
- A request's route awaits the monitor's start then its own launch (up to two launches); the web shows the button pending meanwhile.
- The stored key and the settings contract field `bugMonitor` are kept, now meaning listening (no migration, no contract break).
- The web's monitor-off reasons read the monitor's row switch from the agents list, no longer the settings flag; `bug_monitor_off` now means that switch; `bug_monitor_not_started` gives way to the failed start's own reason.

### Decided during build
- A start Claude Code does not name (no job id or session id)? → `502 bug_monitor_unnamed`, nothing recorded (as the dev agent's `dev_agent_unnamed`); the watch still retries a minute later.
- How does a row click start the monitor (stage 2)? → `POST /v1/projects/{id}/bug-monitor` → `{ sessionId }`, the recorded one else one started, `409 agent_disabled` while its row switch is off, `404` for another project (mirrors `POST …/dev-agent`).
- The reset's order? → Archive, forget, then start the new one (the queued events stay in the state for it; a failed start leaves none recorded, started by the watch or the next request).
- « Activer » with « Lancer les sessions en CLI » off? → The switch saved, then the start refused `409 cli_launch_off`, as the dev agent's.
- `GET /v1/bugs`' `isBugMonitorOn`? → The monitor's row switch (no page reads it).
- A fix request (`POST /v1/bugs/{id}/send`)? → Wakes the monitor before it is queued (BR-16), a failed start refusing it, nothing queued.
- A failed start (unnamed, its launch or its record failing)? → `wake` refuses every caller, watch and requests alike, with that error for a minute (`failedAt` in the monitor's state), so that an unnamed monitor still running is not doubled by each retry (review).
- `bug-monitor`'s intro and glossary « événement », which no delta line can name, still say « its switch is in « Réglages » » and « while the monitor is on (BR-03) »? → Rewritten at the merge: « … its listening is switched in « Réglages » (`app` FR-13), it is switched on and off on its row of Sessions live (`sessions-live` FR-103), where it shows as a session. » and « … that entered « Job done » while « Moniteur de bugs : écoute des sessions » and the monitor's row switch are both on (BR-03). » (review).
- A monitor started outside the watch? → The watch's missing-read count restarts whenever the recorded id changes, so that it is never forgotten on its first read.
- FR-99's monitor-off reasons (two texts before: Réglages' flag, then the row switch)? → One, « Active l’agent bug-monitor dans Sessions live », for the row switch and for `bug_monitor_off`.
- No monitor in the agents list (Selo Ops' checkout in no project)? → Not off: the send answers `checkout_not_found` in its own words.
- The row click's wait (up to ~60 s)? → No pending mark on the row, as the dev agent's start; the request buttons stay pending through their mutation.

## Stages
1. api — `feat(bug-monitor-listening): api — monitor woken on request, listening its own switch`
2. web — `feat(bug-monitor-listening): web — listening switch in Réglages, monitor started from its row`

## Tests
- api: listening off, row on, none recorded: no start, no event; listening on: started, events queued and sent; row off: no start, no event, requests refused; a note and an analysis with none recorded start the monitor then the analysis under it; two requests at once start one monitor; a failed start refuses the request; a fix request is sent with listening off; events queued before listening went off still sent; reset starts a new monitor with listening off; « Activer » with none recorded starts it; BR-14 not run with listening off.
- web: Réglages' switch label and text; FR-99, FR-40 and FR-108 reasons follow the row switch, not the settings flag; a row click on a monitor with no session starts it.
- browser: Réglages at 375 and 1280 px; listening off, « Noter le bug » on the Dashboard Projet starts the monitor and its note; « Faire un retour » « Bug » the same.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

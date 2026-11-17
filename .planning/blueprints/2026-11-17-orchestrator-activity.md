# Orchestrator activity

Pages: `sessions-live` · Domain: `session` · Components: `api`

## Spec delta
- session + BR-44 — An open session whose own state is « Tour terminé » or « Job done » while one of the children its launches named (BR-38: an orchestrator's, the bug monitor's) is open, not archived, and « En cours » or « Démarrage… » is « En cours », so that a parent whose work its children carry on does not read done; its « Job done », the push of that state (`app` FR-05) and the bug monitor's event on it (`bug-monitor` BR-03) thus come once no such child still works.
- session ~ BR-02 — « so that a session whose work a background subagent carries on while the person exchanges short turns with it does not read « Tour terminé ». » → « so that a session whose work a background subagent carries on while the person exchanges short turns with it does not read « Tour terminé »; its children may keep it « En cours » too (BR-44). »
- session ~ BR-28 — « whose current run is still the one the page, the orchestrator or Selo Ops' watch last read and is « Commit à valider », « Tour terminé », « Job done » or « Arrêtée », » → « whose current run is still the one the page, the orchestrator or Selo Ops' watch last read and is, by its own phase whatever its children give it (BR-44), « Commit à valider », « Tour terminé », « Job done » or « Arrêtée », »

## Business decisions
- Which parents inherit? → Those that named themselves in their children's launches: orchestrators and the bug monitor (the reported case is the bug monitor with a running fix session); a child from an « Action suivante » (its source really is done) and the free session embedded in an orchestrator (the person's own work, `session` BR-43) hold nothing.
- Which child states hold the parent? → « En cours » and « Démarrage… » only; a child waiting on the person does not (the parent is resumed with that event anyway, BR-42, and the tree already ranks by its most urgent row, `sessions-live` FR-91).
- Do the « Job done » push and the bug monitor's event wait for the children? → Yes (the parent's done means its whole family's work is done; one source of state, so the watch, pushes and events follow it with no change of their own).
- Can the person still reply to it, and do its children's events still reach it while it reads « En cours »? → Yes, resumability stays on its own run (BR-28), otherwise an orchestrator could not hear a child's question while another child works.
- Archiving such a parent? → Asks for confirmation as any session « En cours » (BR-07) (its children still work).

### Decided during build
- A bug monitor's fix child waiting on the person (review finding) → holds nothing, as approved; the monitor's « Job done » may then push again once that child's next work ends (the monitor is resumed only on « Job done » events, so the approved reason holds for orchestrators alone; kept to stay within the approved decision, a waiting child holding the monitor would be a new iteration).
- A closed bug monitor whose fix child works → keeps its own state (the delta's « open session »; a closed session sits under « Fermées », not among the open rows).

## Technical defaults
- Where the state is derived → in the API's sessions list, after each session is built and its parent links known, so that the web, the watch, pushes, orchestrator events and the bug monitor all read the same state; only `state` changes, `canReply` keeps its own run's value.
- Depth → one level: a parent reads its direct children's own states (no grandchild chain exists today: a child's launches never name it).
- No contract change, no handoff, no web stage (the web shows the state the API gives; FR-14 and FR-91 follow it).

### Decided during build
- A carried parent's step and substep → its own run's, unchanged (only `state` changes; the row may show its finished run's last step under « En cours », cosmetic).

## Stages
1. api — `feat(orchestrator-activity): api — a parent whose named child still works reads « En cours »`

## Tests
- api: sessions list: an orchestrator at « Job done » / « Tour terminé » with a named child « En cours » (and one « Démarrage… ») reads « En cours »; the bug monitor with a working fix child too; an archived or closed child, a child at « Attend ta réponse », a child linked from an « Action suivante » or embedded hold nothing; a closed parent keeps its own state; the inheriting parent keeps `canReply` true. Watch: the parent's « Job done » push and bug monitor event fire only on the tick its last working child stops working; a child's event still reaches the orchestrator while another child works.
- web: none (no web change).
- browser: none (no front change; the badge follows the API's state).

## Progress
- [x] Stage 1 — api
- [x] Review
- [x] Spec merged

# Free session embed

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- session ~ BR-38 — « or because that session or an orchestrator (BR-39) named itself in the launch as the parent; » → « or because that session or an orchestrator (BR-39) named itself in the launch as the parent; a free session whose exchange an orchestrator's launch carries (BR-43) has that orchestrator as its parent, unless it has one already; »
- session ~ BR-41 — « an event is a state one of an orchestrator's own children (BR-38) enters » → « an event is a state one of an orchestrator's own children (BR-38) enters, the free session embedded in it (BR-43) aside, »
- session ~ BR-43 — « the launch links the two sessions in no way (no parent, BR-38) and leaves the free session as it is; » → « once Claude Code names the orchestrator's id (BR-24), the launch records the free session as its child (BR-38), so that it shows under the orchestrator with the sessions it starts, and leaves it as it is otherwise: never archived on « Job done » (BR-40 holds for the children the orchestrator's launches named), no event to the orchestrator (BR-41), a reply or an answer the person gives the orchestrator for it relayed as to any child (BR-39); a free session that already has a parent keeps it, and the launch goes on unlinked; »
- sessions-live ~ FR-96 — « the orchestrator starts as a session of its own (`session` BR-43); » → « the orchestrator starts as a session of its own, the free session then showing under it as one of its sessions (FR-91, `session` BR-43); »
- sessions-live ~ FR-92 — « the centre of a child shows « Lancée par {titre du parent} » under its project » → « the centre of a child shows « Sous-session de {titre du parent} » under its project »

## Business decisions
- What « embarquée » means? → The free session becomes the orchestrator's child (its parent link), listed and grouped under it (FR-91, FR-92) like the sessions it starts; the orchestrator itself still has no parent (the request: under it, the orchestrator a session of its own).
- Archived when it reaches « Job done »? → No: it is the person's own conversation, not a piece of work the orchestrator started; archiving it after their next turn would hide it (BR-40 already covers only children whose launch named the parent).
- Its states sent to the orchestrator as events? → No: each turn the person has in the free session would resume the orchestrator with noise (BR-41, BR-42).
- The orchestrator relays the person's answers to it? → Yes, as to any of its children, only what the person said (BR-39 unchanged: « one of its sessions »).
- « Lancée par » under a session it did not launch? → The label reads « Sous-session de {titre} » for every child, true for all of them, no new field to tell them apart.

## Technical defaults
- Link → a third kind of parent link (« embedded ») beside « next » and « named », so that the auto-archive, which takes « named » alone, leaves it out untouched; the column is plain text, no migration.
- Events → the orchestrator watch skips the children linked as « embedded ».
- A free session with a parent already, or a second orchestrator from the same free session → the first link stays (BR-38 « for good »), the launch succeeds.
- No session id from Claude Code at the launch → no link, as for the orchestrator record (BR-41).
- Orchestrator instructions → the exchange's header says the free session is now listed as its child, the person's conversation, not a piece of work to follow up.
- Demo → the seeded free session linked as the embedded child of the seeded orchestrator, so that the browser test sees it without a real launch.

### Decided during build
- A launch whose « Action suivante » source or named parent is the free session itself → no embedded link (the orchestrator is then that session's child: linking back would make a cycle that hides both from the list's roots).
- Demo's free session in another project (selo-ops) than the seeded orchestrator (harbor-mobile) → linked as is, its project shown on its row (FR-91), rather than seeding a second free session with its transcript (demo data only; a real launch requires the same project, BR-43).
- Orchestrator's note → one sentence in the exchange's header, cut or not (« now listed as your child: the person's own conversation, not a piece of work to follow up or report on »), written before the launch, so it also shows when no link is recorded (no session id, a parent already, the free session the orchestrator's parent); its instructions' step on the children waiting on the person leaves that free session aside.
- Web test → none: the front has no component unit tests (web/CLAUDE.md); « Sous-session de » checked in the browser test.

## Stages
1. api — `feat(free-session-embed): api — the free session becomes the child of the orchestrator its exchange started`
2. web — `feat(free-session-embed): web — « Sous-session de » under a child's project`

## Tests
- api: a launch with a free session records it as the orchestrator's child (kind embedded), listed with that `parentId`; a free session with a parent keeps it, launch 201; no session id → no link; a launch without it unchanged; the embedded child entering « Tour terminé » or « Job done » queues no event and is not archived; a named child still is (existing tests); the existing « no parent recorded » case flipped.
- web: none (a component, no unit test by convention); the child's centre reads « Sous-session de {titre} » in the browser test.
- browser: demo, 1280 px and 375 px — a free session under its orchestrator in Liste and Cartes, its centre's « Sous-session de », the orchestrator's « Sous-sessions » listing it.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [-] Browser test: 1280 px passed (Liste, Cartes, « Sous-session de », « Sous-sessions »); 375 px not run (the Chrome window would not shrink below the desktop width)
- [x] Spec merged

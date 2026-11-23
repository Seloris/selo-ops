# Batched landings

Pages: `workbench`, `help` · Domain: `dev-agent`, `session` · Components: `api`, `web`

## Spec delta
- dev-agent ~ BR-03 — « …it never answers a child's landing question nor lands itself, since a session in a worktree cannot run git on the project's checkout; when Selo Ops' event gives it a worktree to land (BR-07), … stays its own child, read and answered as any other; a work Selo Ops hands it… » → « …it never answers a child's landing question, nor lands itself nor starts a landing session, whatever the mode and whatever the person asks it, a work landing only from the Dashboard Projet (`workbench` FR-11, FR-35): once a child's work is registered in the landing queue, it tells the person that it waits in « File de merge » for « Tout merger »; a work Selo Ops hands it… »
- dev-agent - BR-07 — « When Selo Ops reads a landing entry of the project « Prêt » (`project` BR-07), … so that squashed work lands with the person's yes where they already are. »
- dev-agent - BR-11 — « While two or more of the dev agent's children (`session` BR-38) are in flight at once … the person's « Merger » on an entry (`workbench` FR-04) still sends its own yes. »
- dev-agent + Non-goal: « A landing started by the dev agent or by Selo Ops on its own, whatever the mode: ready works wait in the landing queue for the person's click. »
- session ~ BR-24 — « …or a worktree's landing (BR-47) from the Dashboard Projet's « Lancer le merge » (`workbench` FR-11) or a dev agent (`dev-agent` BR-03), that launch… » → « …or a worktree's landing (BR-47) or a release train (BR-56) from the Dashboard Projet's « Lancer le merge » or « Tout merger » (`workbench` FR-11, FR-35) alone, that launch… »
- session ~ BR-28 — « …on its switch-on (`dev-agent` BR-06) or a dev agent on « Relancer l'agent dev » (`workbench` FR-34), while… » → « …on its switch-on (`dev-agent` BR-06), while… »
- session ~ BR-39 — « …a new child only for a new subject, a dev agent's landing child aside (`dev-agent` BR-03); and… » → « …a new child only for a new subject; and… »
- session ~ BR-42 — « …never buried under events, save the person's « Relancer l'agent dev », `workbench` FR-34)… » → « …never buried under events)… »
- session ~ BR-47 — « …naming that worktree's landing entry (`project` BR-07, `dev-agent` BR-03);… » → « …naming that worktree's landing entry (`project` BR-07, `workbench` FR-11, FR-35);… »
- session ~ BR-48 — « …(BR-44); a prompt that also asked the person about a landing (`dev-agent` BR-07) leaves the question as it is. » → « …(BR-44). »
- session ~ BR-49 — « …whoever asks (the Dashboard Projet's « Lancer le merge », `workbench` FR-11, or a dev agent, `dev-agent` BR-03):… » → « …from the Dashboard Projet's « Lancer le merge » or « Tout merger » (`workbench` FR-11, FR-35):… »
- session ~ BR-56 — « …by the Dashboard Projet (`workbench` FR-35) or the dev agent (`dev-agent` BR-11), in… » → « …by the Dashboard Projet's « Tout merger » alone (`workbench` FR-35), in… »
- workbench ~ FR-25 — « …each with its worktree and subject, marked « en attente » while the mode is « Auto » (`settings` BR-08), else with its « Merger » and « Lancer le merge » as its detail shows them (FR-04, FR-11); with no landing… » → « …each with its worktree and subject, its checkbox (FR-35) and « Lancer le merge » (FR-11), whatever the mode, a waiting entry landing only on the person's click; with no landing… »
- workbench ~ FR-35 — « …shown while at least two entries wait, starts at once the release train of those entries (`session` BR-56), whatever the mode and the dev agent, with the toast « Merge de {n} PR lancé »;… » → « …shown while at least one entry waits, starts at once the release train of those entries (`session` BR-56), a single one as its own landing (FR-11), whatever the mode and the dev agent, with the toast « Merge de {n} PR lancé » (« Merge lancé » for one);… »
- workbench ~ FR-11 — « …in auto mode, its request the landing a dev agent's landing child gets (`dev-agent` BR-03), with the toast « Merge lancé »;… so that a project with no dev agent lands from its Dashboard Projet too. » → « …in auto mode, its request asking it to land that worktree on the base branch following the « Where commits go » section of selo-flow's rules read in the plugin's greatest version folder, its « Who lands » and step 4 in full: the commit checked, a conflict resolved in the worktree as a developer would, technical choices taken alone and only a business choice asked of the person, then the squash, the commit, the worktree, its branch and its entry removed, never forcing, that request being the landing's yes, with the toast « Merge lancé »;… so that an urgent fix lands without waiting for the others (FR-35). »
- workbench - FR-04 — « « Merger », shown for a « Prêt » entry that is not orphan … the yes kept for it, while it is switched off (`dev-agent` BR-06). »
- workbench - FR-34 — « In the title line of « File de merge », « Relancer l'agent dev ({n}) », … moves again without a terminal. »
- help ~ FR-05 — « …a worktree (commits on its branch, then one squashed commit on the base branch on the person's yes, unless their mode is « Auto »: made at once and shown once made) and… » → « …a worktree (commits on its branch, then one squashed commit that waits in the Dashboard Projet's « File de merge » until the person's « Tout merger » lands the waiting ones together, one version for them all, whatever their mode) and… »

## Business decisions
- What `SELO_MODE` means now → in Selo Ops it no longer touches landings: « Manuel », « Supervisé » and « Auto » show the same queue (no « en attente », no « Merger »); it still sets a fastlane's commit yes on the base branch and the yes inside a landing session the person types in a terminal (the selo plugin's `land`, out of this repository); the header keeps showing it (the person decides when main moves; « Auto » means no question during the work, not shipping on its own)
- The dev agent's land events and the auto hold (`dev-agent` BR-07, BR-11) → removed: it never starts a landing, even asked in its conversation, and points the person to « Tout merger »; it still tells them a child's work is ready (one way in, nothing to keep in sync with the button)
- « Merger » (FR-04) and « Relancer l'agent dev » (FR-34) → retired, both only fed the dev agent's land events; this reverses FR-34's fix of 8152a70 (no event left to resend: « Tout merger » unsticks the queue)
- The button → « Tout merger ({n}) » / « Merger la sélection ({n}) » stays in the title line of « File de merge », Dashboard Projet « PR », shown from one waiting entry, a single one landed as its own landing; not added to Sessions live nor the dev agent's row (already built where the queue is read; one place)
- Single « Lancer le merge » (FR-11) → kept on each entry, in the queue and the detail, an escape hatch for an urgent fix at the cost of its own version bump (a hotfix must not wait for the batch)

## Technical defaults
- Upgrade → the stores `devAgentLandsSent`, `devAgentLandsRequested` and `devAgentTrainHolds` deleted, and land or train events still unsent in a dev agent's queue dropped on the first tick (else they land something after the deploy)
- Launch route → `POST /v1/launches` no longer takes `landing` (400): only the Dashboard Projet's land and train routes start a landing, so no agent can
- Dashboard Projet routes → the yes (`land`) and relaunch routes removed, `isRequested` and `lastSent` dropped from the landings response; « Tout merger » with one entry calls the single landing route (a train takes 2 worktrees at least)
- Dev agent's instructions and their restatement (BR-04) → the landing rule replaced by the sentence of BR-03; the land and train event texts removed
- Instruction files → root `CLAUDE.md` « Versioning »: a release train starts from « Tout merger » alone

### Decided during build
- `workbench` FR-11 cited the landing request `dev-agent` BR-03 no longer holds → its request stated in FR-11 itself, its reason now the urgent fix (a `~` line added; else the merged spec cites a rule that is gone)
- BR-03's rule count → « four » kept (the pilot rule, the landing rule, the handed work, no project work: the blueprint's « three » was a miscount)
- Old stores → deleted by a custom migration (`0037_drop_dev_agent_lands`); a stored `land` or `train` event dropped as the queue is parsed, never sent, the other events kept (else one stale event would fail the whole queue's parse and lose it)
- Public launch → `POST /v1/projects/{id}/sessions` takes the strict schema without `landing` (400); the land and train routes still pass it to the launch service

## Stages
1. api — `feat(batched-landings): api — no landing started by Selo Ops nor the dev agent`
2. web — `feat(batched-landings): web — merge queue landed only by « Tout merger » or « Lancer le merge »`
3. docs — `docs(batched-landings): instructions — release train from « Tout merger » alone`

## Tests
- api: a « Prêt » entry of a project with a dev agent queues no event in mode `auto`, `supervised` or `manual`, two children in flight neither; old stores and queued land and train events dropped; the launch route refuses `landing`; the train and single landing routes unchanged
- web: queue rows show the checkbox and « Lancer le merge » in every mode, no « en attente », « Merger » nor « Relancer l'agent dev »; « Tout merger (1) » launches the single landing, toast « Merge lancé »
- docs: none (instruction text only)
- browser: Dashboard Projet « PR » on the demo in mode « Auto » with three « Prêt » entries, then one, 1280 px and 390 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Stage 3 — docs
- [x] Review
- [x] Browser test · 1280 px, mode « Auto »: three entries, then one (« Tout merger (1) » on the single landing route); 390 px not reached (the browser window would not narrow)
- [x] Spec merged

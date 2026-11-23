# Train landing session

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- session ~ BR-56 — « …Selo Ops records the train as the landing of each of its entries (BR-47, BR-49), its parent the one its launch named, never a developing session, its title… » → « …Selo Ops records the train as the landing of each of its entries (BR-47, BR-49), its parent the project's recorded dev agent not switched off (`dev-agent` BR-06), else the one its launch named, never a developing session, so that it sends its events to that dev agent (BR-41) and shows under it, and also under each session it lands (`sessions-live` FR-141), its title… »
- session ~ BR-38 — « …a landing session has instead as its parent the session that developed the work when its launch found one (BR-47), whoever launched it, its launcher still the session its events go to (BR-41); … » → « …a landing session has instead as its parent the session that developed the work when its launch found one (BR-47), whoever launched it, its launcher still the session its events go to (BR-41), and a release train the project's dev agent as BR-56 says; … »
- session ~ BR-41 — « …a landing session it launched (BR-47) included wherever that one shows, a landing never giving an event to the session it shows under, … » → « …a landing session it launched (BR-47) included wherever that one shows, a release train under it (BR-56) included whoever launched it, a landing never giving an event to another session it shows under, … »
- sessions-live + FR-141 — In the list, a landing session (`session` BR-47) not archived also shows under each session it lands other than its parent, whenever that session's row shows, in any block, as FR-122's compact line right under that row (in Cartes, the first line of that session's card when it is a root card, unless that card lists the train already), a click opening it; it is no child there: not counted in « {N} sous-sessions » nor in the block's counts, no part of that session's rank, never archived with it (FR-121), so that each work shows the release train that merged it.

## Business decisions
- Train with no dev agent recorded, or one switched off → parent the one its launch named, else none, still shown under each session it lands (« never at the root » cannot hold without an agent; an agent switched off takes no new children, as `dev-agent` BR-08)
- « Each session whose work it lands » → the session it lands (`session` BR-47, the one reading « Mergé par »), not a new lookup (already recorded per entry, the same session in practice)
- How it shows there → FR-122's compact line, not a nested row (the train belongs to one tree, the dev agent's; a second full row would double its counts, folds and state)
- A train « Tout merger » started → a child of the dev agent like the ones it starts: archived after « Job done » once consulted (BR-40), its lines under the landed sessions going with it (their detail keeps « Mergé par », FR-105)
- One rule for every landing → FR-141 holds for a single landing too, which shows nothing new while its parent is the session it lands (no second code path)

### Decided during build
- A train whose launch names another parent (a session launching it naming itself) → under the dev agent all the same, its events going to the dev agent, not to that launcher; the named parent only with no dev agent or one switched off (the delta's BR-56 and BR-41, and the ticket's « sub-session of the dev agent, never at the root, handled by it »; an « Action suivante » source loses to the dev agent too)
- Cartes → the train line only on a landed session's root card, none under a landed session shown as a line of another card (a line holds no line; the common case, a work and its train both under the dev agent, already lists the train in the dev agent's card)

## Technical defaults
- Parent → the launch's existing dev agent parent (BR-08's lookup) extended to every train, ahead of the parent its launch names, recorded `named`; the dev agent's own train launch already names itself
- Train rows' developing session → stays empty (it would win over the dev agent as the list's parent, and change the Journal's attribution)
- Events → no change: the watch reads the recorded parent link, the dev agent's; a train runs in the checkout, so BR-11's « in flight » never counts it
- Lines under landed sessions → computed in the web from each landed session's `landedBy`, outside the tree's nodes (no duplicate row, no API field)
- Trains already launched with no parent → unchanged, no backfill
- Demo → harbor-mobile gains a running release train under its dev agent, landing two of its sessions

### Decided during build
- Demo's train project → harbor-mobile, not atelier-web (atelier-web has no dev agent in the demo; recording one would add « Confier au dev » there, and a running train would mark its « Prêt » entries launched and block « Tout merger (3) »); two new job-done worktree sessions landed, roots of the list, the dev agent's children unchanged
- Cards' train line → not added when the root card's tree lists the train already (a train with no dev agent under a session of that tree), so one line, one key
- Where the lines' lookup lives → one map by landed session over every session of the page, handed to each list and card grid (a train in another block, the dev agent's « Agents » rows, still found)

## Stages
1. api — `feat(train-landing-session): api — release train launched under the project's dev agent`
2. web — `feat(train-landing-session): web — release train shown under each session it lands`

## Tests
- api: a train launched with no parent gets the dev agent as named parent; none with no dev agent or one switched off; a named parent loses to the dev agent, kept while it is switched off; a single landing's parent unchanged; a train child's « Job done » queues an event for the dev agent
- web: a train shows as a compact line under each landed session not its parent, nested under the dev agent once; not counted in their « sous-sessions » nor ranks; none once archived; a single landing under its developing session not doubled; in Cartes, one line
- browser: demo Sessions live, harbor-mobile's dev agent tree with the train nested and its lines under both landed sessions, a click opens it; 1280 and 390 px; Cartes at 1280 px, the landed root card's first sub-session line is the train

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

# Try slot badge

Pages: `sessions-live` · Domain: `project` · Components: `api`, `web`

## Spec delta
- sessions-live + FR-97 — While the worktree of a session holds a run « En cours » (`project` BR-05: a `/selo-flow:try`, a `/selo-flow:run`), a small badge with that run's slot number follows its fir tree wherever the tree shows (FR-52, FR-82), named « Slot {n} » on hover and for screen readers, so that the person sees on which slot, and so on which ports, that worktree's app runs; a stopped run, or a session of the base folder, shows none.

## Business decisions
- Shown on `try` only, or whenever the worktree runs its app? → Whenever the worktree holds a run « En cours », whatever the skill (a try starts its demo for the test and stops it after, so it shows while try runs; a `run` left going keeps its slot, and the number tells where to open it).
- A session of the base folder? → No badge (several sessions share the base checkout, its run belongs to none of them; the request places the number beside the tree).
- Where? → Beside the tree, wherever it shows: the list, the cards, the compact list while a session is open; not in the detail (not asked).
- What does it read? → The bare number in a small pill, « Slot {n} » in its tooltip and accessible name (the same word as the « Slots » of the Projects page, `projects` FR-17).

### Decided during build
- The cards (FR-13) → no badge: they show no tree (FR-52 holds the tree to the rows), and FR-97 follows the tree; the badge shows in the list and in the compact list of both views (FR-82), and the browser test checks those (the decision "Where?" named the cards by mistake).
- Sessions outside selo and sessions just launched, in a worktree → they get the badge too (the same rule as the tree of FR-52, which shows for them; read from the folder and the repository every session has).

## Technical defaults
- Contract → each session gains a nullable slot number, the number of the run « En cours » whose root is the session's worktree root (null outside a worktree, with no live run); `openapi.json` regenerated, the web's `prepare` run first.
- Matching → the worktree root taken from the session's folder (its prefix up to `.claude/worktrees/{name}`, the folder may be a subfolder), compared with the slot's root through the existing path normalisation (slashes, case).
- Reading → the existing slot reader (`project` BR-05's liveness, read-only), injected into the sessions service, read once per repository per list, on the 5 s poll (a pid check is `process.kill(pid, 0)`, no process spawned).
- Two live runs on one worktree (should not happen) → the lowest number.
- Demo → one worktree of atelier-web that has a demo session gets a live run held by the demo's process, so the browser test sees a badge; the stopped run stays, so the Projects page still shows an « Arrêté » one.

### Decided during build
- Demo worktree → one-step-checkout, the only atelier-web worktree with a session, gets a live run on slot 2 beside its stopped slot 1 (the browser's « no badge » case is then a worktree session with no live run, selo-ops' duration-chart; the stopped-run-only case is covered by the api test).

## Stages
1. api — `feat(try-slot-badge): api — each session's slot, the live run of its worktree`
2. web — `feat(try-slot-badge): web — the slot number beside the worktree's tree`

## Tests
- api: sessions list: a worktree session whose worktree holds a live run gets its slot number; a subfolder of that worktree too; a stopped run, a run of another worktree, and a base-folder session with a live slot 0 give null.
- web: none (no pure module; the badge is a component).
- browser: Sessions live on the demo: the worktree session with a live run shows the badge beside its tree in the list, the cards and the compact list, « Slot {n} » on hover; the one with a stopped run shows none; at 1280 px and 390 px (the narrow copy of the tree).

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

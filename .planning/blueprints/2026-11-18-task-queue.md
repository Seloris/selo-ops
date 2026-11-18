# Task queue

Pages: `workbench`, `bugs` · Domain: `task-queue` (new), `session`, `bug-monitor` · Components: `api`, `web`

## Spec delta
A `~` line quoting pieces between `…` replaces each piece in place, the rest of the text unchanged. `task-queue` is a new domain sheet, its glossary: `file` (`TaskQueue`, a project's tasks in their order and its « Tâches en parallèle »), `tâche` (`Task`, one work to start as a selo pilot), `place` (`slot` of the queue: a task holding one counts against « Tâches en parallèle »).
- task-queue + BR-01 — A project's task queue is Selo Ops' own data, per project, kept across its restarts: its tasks in their order, each with its title (its request cut at 80 characters when it has none), its request, its origin (typed, an idea `project` BR-08, a bug `bug-monitor` BR-06) and, once started, its session; and its « Tâches en parallèle », from 0 (« En pause ») to 5, 2 while never set; Selo Ops never writes it into the project's files, the ideas file and the bug list staying as they are.
- task-queue + BR-02 — A task is « En file » until started; « En cours » from its launch while its session works or waits on the person; « À lander » while its session's worktree has a landing entry (`project` BR-07), whatever its status; « Landée » once that entry is gone and git records that worktree no more (its landing removed it); « À voir » once its session reads « Job done » or « Arrêtée », is archived or gone from the export with neither (a question left, a blueprint left to build, an error, an entry removed by hand), or its start failed, with the reason; a task « En cours » or « À lander » holds a place, the others none, so that the queue caps the works not yet on the base branch, not only the sessions running.
- task-queue + BR-03 — On each tick of its watch (`app` FR-15), while « Lancer les sessions en CLI » is on (`settings` BR-05), for each project holding fewer places than its « Tâches en parallèle », Selo Ops starts its first « En file » task through its launch (`session` BR-24), one per project per tick, in the project's checkout, in auto mode, its command always `/selo-flow:pilot {request} --worktree --questions none`, whatever the project's settings, the lane pilot picks or the selo options its request ends with (dropped), named after its title (`session` BR-37), naming its bug while that bug is « ouvert » (`bug-monitor` BR-07), else going under the project's dev agent (`dev-agent` BR-08), whose landings take its work as its entry comes (`dev-agent` BR-07), the Atelier's « Lancer le landing » doing it while none is recorded (`workbench` FR-11), one landing at a time per project (`session` BR-49); a start refused or failed puts the task « À voir » with its reason; lowering « Tâches en parallèle » stops no task; so that each task runs in a new worktree of its own, never in the shared checkout, and merges stay serialized through landings.
- session ~ BR-01 — « …the fix session launched for a bug (`bug-monitor` BR-09), session links,… » → « …the fix session launched for a bug (`bug-monitor` BR-09), the task queues (`task-queue` BR-01), session links,… »
- session ~ BR-24 — « …the fix the person accepts on its question (`bug-monitor` BR-08), while… » → « …the fix the person accepts on its question (`bug-monitor` BR-08), or a project's task queue its next task (`task-queue` BR-03), while… »
- session ~ BR-49 — « …is refused, so that two sessions never land the same work at once;… » → « …is refused, so that two sessions never land the same work at once, and so is one while another landing session of the same project is open, not archived and neither « Job done » nor « Arrêtée », so that two landings never write the project's checkout at once;… »
- bug-monitor ~ BR-07 — « The fix session the person starts from « Lancer la correction » (`bugs` FR-05, `sessions-live` FR-107) has… » → « The fix session the person starts from « Lancer la correction » (`bugs` FR-05, `sessions-live` FR-107), or that the task queue starts for a bug put in it (`bugs` FR-10), has… »
- bug-monitor ~ BR-09 — « …or from an analysis session's « Oui » (BR-08), runs,… » → « …or from an analysis session's « Oui » (BR-08), or by the task queue for a bug put in it (`bugs` FR-10), runs,… »
- bugs + FR-10 — An « ouvert » bug's detail also offers « Mettre en file », which adds at the end of Selo Ops' own project's task queue (`task-queue` BR-01) a task named after the bug's title, its request the one « Lancer la correction » fills (FR-05), its origin the bug, with the toast « Bug mis en file »; once it starts the bug turns « lancé » (`bug-monitor` BR-09); disabled with « Déjà dans la file » on hover while a task made from it is « En file », « En cours » or « À lander », else as « Lancer la correction » is.
- workbench ~ FR-01 — « …then two segments « À lander · {n} » and « Idées · {n} », the one chosen kept in the address, « À lander » on opening (an address naming another segment opens « À lander »),… » → « …then three segments « File · {n} », « À lander · {n} » and « Idées · {n} », the one chosen kept in the address, « File » on opening (an address naming another segment opens « File »),… »
- workbench + FR-13 — « File » lists the project's tasks (`task-queue` BR-02) read again every 5 s: those « En cours » and « À lander » first, then « En file » in their order, then « À voir » and « Landée », each with its title, state, origin (« Idée », « Bug », none when typed), age and, once started, its session's state; none says « File vide »; above them « {n} / {N} places » and « Tâches en parallèle », « En pause » or 1 to 5 (`task-queue` BR-01), saved on change; while « Lancer les sessions en CLI » is off, « File en attente : active le mode CLI dans Réglages ».
- workbench + FR-14 — « Ajouter une tâche » opens a form in the Atelier, « Titre » optional and « Demande » required; « Ajouter » puts the task at the end of the file with the toast « Tâche ajoutée ».
- workbench + FR-15 — A task « En file » offers « Monter » and « Descendre », one place in the order; a started one « Voir la session », which opens its session in Sessions live; one « À voir » « Remettre en file », at the end, its next start a new session; every one « Retirer de la file », asking « Retirer cette tâche ? » and saying for a started one that its session and worktree stay and its place frees; « Retirer les landées » removes every « Landée » one.
- workbench + FR-16 — An idea's detail (FR-09) also offers « Mettre en file », which puts at the end of the file a task with the idea's title and text as « Lancer » fills them, its origin the idea, with the toast « Idée mise en file »; disabled with « Déjà dans la file » on hover while a task made from that idea is « En file », « En cours » or « À lander ».
- workbench ~ FR-11 — « …once a landing session was launched for the entry's commit (`session` BR-49), and while it starts;… » → « …once a landing session was launched for the entry's commit, with « Un landing est déjà en cours pour ce projet » while another landing session of the project runs (`session` BR-49), and while it starts;… »
- workbench ~ FR-10 — « …a refused or failed read, land or removal is worded… » → « …a refused or failed read, land, removal or change of the file is worded… »

## Business decisions
- Who dequeues → Selo Ops on its watch, each task a `/selo-flow:pilot … --worktree --questions none` in auto mode, pilot picking the lane (counting needs no agent; works with or without a dev agent, which files and lands them when there is one)
- When a place frees → once the task's work landed (its worktree gone), or its run ended with nothing to land (« À voir »), never at its « Job done » alone (N caps the unlanded works, so merges never pile up; no place leaks)
- Landings → one at a time per project, enforced for every launcher (dev agent, « Lancer le landing »), each syncing and solving its conflicts in its worktree as selo's step 4 does; mode « Auto » with a dev agent chains them alone, else each waits for the person's yes (the yes stays where it is today)
- What counts and N → queue tasks only, per project, « En pause » to 5, 2 by default (sessions the person or the dev agent starts stay free)
- Where and fed by → a « File » segment first in the Atelier, opening on it; a typed task, « Mettre en file » on an idea and on an « ouvert » bug (Selo Ops' project, under the bug monitor, « lancé » at its start); a new domain sheet `task-queue`; ideas and bugs never rewritten
- Where a queued task runs → always in its own worktree, enforced: the dequeue always launches with `--worktree`, never in the shared checkout, whatever the project's settings or the lane (the person's decision; keeps merges serialized through landings)

### Decided during build
- A request ending with selo options (`--fastlane`, `--worktree {name}`, `--questions …`) → the options dropped before `--worktree --questions none` are added (enforces the worktree decision; added to `task-queue` BR-03)
- A bug's task put back in the queue once its bug is « lancé » (by its earlier try) or no longer open → started as a plain task, without the bug, never refused `bug_not_open` (the person's requeue is the decision; the bug's status left as it is; added to `task-queue` BR-03)

## Technical defaults
- Storage → PGlite tables, tasks (project, position, title, request, origin kind and key, session id, error) and the parallelism per project, with a migration
- Routes → `GET /v1/projects/:id/queue` (tasks with their state, places, parallelism), `PUT …/queue/parallelism`, `POST …/queue/tasks`, `POST …/queue/tasks/:task/move` (`up`|`down`), `POST …/queue/tasks/:task/requeue`, `DELETE …/queue/tasks/:task`, `DELETE …/queue/landed`; `409 already_queued` for an idea or bug in the file
- State → derived at each read from the export (session state, worktree), the landing entries and git's worktree list; only the session id and the error are stored
- Dequeue → beside the dev agents on the watch's tick, through the launch service with `bugId`; a launch whose session id stays unknown once it leaves `session` BR-35's list (1 h) is « À voir »
- Origin keys → an idea by the Atelier's `?idea=` key, a bug by its id; a request bounded as a launch's
- Landing per project → checked in the launch service from the landing links and their sessions' states, `409 landing_running`
- Demo → atelier-web's queue: one « En cours », its « Prêt » entry's session as « À lander », two « En file », one « À voir »

### Decided during build
- When a task is taken → its start time stored before the launch, the task claimed only while unset (a launch whose session id stays unknown holds its place and is never started twice; the 1 h rule counts from it)
- State order → an entry of its worktree first, whatever its status (« À lander »), then its worktree gone (« Landée »), then its session's end (« À voir »): a child the dev agent archived on « Job done » keeps its place while its work waits to land
- A task's worktree → the session's folder under `.claude/worktrees/{name}`, as sessions-live FR-105 reads it; a worktree removed without landing also reads « Landée » (shortcut: no record that an entry existed)
- « À voir » reasons → `failed` (the problem's code kept as `error`), `unknown-session`, `done`, `stopped`, `archived`, `gone`; the Atelier words them
- Landing per project → `GET …/landings` adds `isLandingRunning` for FR-11's hover; the dev agent's rules say what `landing_running` means (start it once the other ended)
- An idea's key → the Atelier's `ideaKey`, taken as given, the idea not looked up in the file
- A task in the address → `?task={id}` beside `?atelier=`, as `?idea=`; « Landée » tinted `--hue-changelog`, the journal's hue (no landing token fits a done work)
- An idea's title over 80 characters → cut to 80 by the Atelier before the add, as a bug's; the form's fields bounded as the API's, so no 400 field error reaches it
- Left open from the review → the queue's read lists the sessions once per request (a poll every 5 s per open « File »), and the tick awaits each start (30 s at most per launch): both kept, cheap enough for N ≤ 5 and the tick being sequential

## Stages
1. api — `feat(task-queue): api — task queue, dequeue on the watch, one landing per project`
2. web — `feat(task-queue): web — Atelier « File » segment, « Mettre en file » on ideas and bugs`

## Tests
- api: each state of BR-02 (landed, entry removed by hand, stopped, archived, failed start); places held; dequeue one per tick, always in the project's checkout with `--worktree` (a request ending with its own selo options too), respects N, « En pause », CLI off waits, bug named, no-bug task under the dev agent, failure to « À voir »; routes 404/409/422, move, requeue, remove, clear landed, `already_queued`; landing refused while another of the project runs
- web: « File » first and in the address, order and tags, places and « Tâches en parallèle », add form validation, move, requeue, remove confirmation, clear; idea and bug « Mettre en file » and their disabled state; FR-11's new hover
- browser (demo): atelier-web « File » add, reorder, remove, parallelism; an idea and a bug put in the file; 1280 and 360 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review (findings fixed, two left open under Decided during build)
- [ ] Browser test (1280 px passed; 360 px not verified)
- [x] Spec merged

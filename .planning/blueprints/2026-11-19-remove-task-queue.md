# Remove task queue

Pages: `workbench`, `sessions-live`, `bugs` · Domain: `task-queue` (retired whole), `session`, `dev-agent`, `bug-monitor` · Components: `api`, `web`

## Spec delta
A `~` line quoting pieces between `…` replaces each piece in place, the rest unchanged. Glossary: `session`'s `état` drops « , « En file » ». The `task-queue` sheet, every BR retired below, is deleted at the merge, along with every citation of it.
- task-queue - BR-01 — « A project's task queue is Selo Ops' own data, per project, kept across its restarts:… »
- task-queue - BR-02 — « A task is « En file » until started;… »
- task-queue - BR-03 — « On each tick of its watch (`app` FR-15), while « Lancer les sessions en CLI » is on (`settings` BR-05), for each project holding fewer places than its « Tâches en parallèle »,… »
- task-queue - BR-04 — « A session the project's recorded dev agent is named as the parent of in its launch (`session` BR-38):… »
- session ~ BR-01 — « …the fix session launched for a bug (`bug-monitor` BR-09), the task queues (`task-queue` BR-01), session links,… » → « …the fix session launched for a bug (`bug-monitor` BR-09), session links,… »
- session ~ BR-24 — « Selo Ops starts a session, or puts it in its project's task queue (`task-queue` BR-04), only on… » → « Selo Ops starts a session only on… » and « …a project's dev agent (`dev-agent` BR-02), or a project's task queue its next task (`task-queue` BR-03), while… » → « …or a project's dev agent (`dev-agent` BR-02), while… »
- session - BR-51 — « A task « En file » of a project's task queue (`task-queue` BR-02) is listed as a session « En file »,… »
- dev-agent ~ BR-03 — « …and five rules:… » → « …and four rules:… » and « …then it tells the person; every child it launches goes through the project's task queue (`task-queue` BR-04): one Selo Ops answers as put « En file » it tells the person with its place and never launches again; a work Selo Ops hands it… » → « …then it tells the person; a work Selo Ops hands it… »
- dev-agent ~ BR-10 — « A work the person hands a project's dev agent: a typed task (`workbench` FR-14), an idea… » → « A work the person hands a project's dev agent: an idea… » and « …which it starts as a new subject (BR-03), a bug's fix naming the bug in its launch, so that every such work enters the task queue (`task-queue` BR-04);… » → « …which it starts at once as a new subject (BR-03), a bug's fix naming the bug in its launch, so that the person hands work where they are and the dev agent follows it;… » and « …a bug is refused while an event handing its fix waits unsent or a fix of it is « En file » or holds a place, and a fix the dev agent launches while another one already waits or runs is refused (`task-queue` BR-04, « ouvert » no more, `bug-monitor` BR-09). » → « …a bug is refused while an event handing its fix waits unsent, and a fix the dev agent launches for a bug no longer « ouvert » is refused (`bug-monitor` BR-09). »
- bug-monitor ~ BR-07 — « …which starts it as its child through the task queue, so that… » → « …which starts it at once as its child, so that… »
- bugs ~ FR-05 — « …(« Il la lance dans la file du projet ; le bug passe « lancé » à son démarrage. »)… » → « …(« Il la lance aussitôt ; le bug passe « lancé » à son démarrage. »)… »
- sessions-live - FR-112 — « A sous-session the person adds under a dev agent (FR-102) that Selo Ops puts in the task queue rather than starting… »
- sessions-live - FR-113 — « A session « En file » (`session` BR-51) shows as a row with the badge « En file »… »
- workbench ~ FR-01 — « …then three segments « File · {n} », « PR · {n} » and « Idées · {n} », the one chosen kept in the address, « File » on opening (an address naming another segment opens « File »),… » → « …then two segments « PR · {n} » and « Idées · {n} », the one chosen kept in the address, « PR » on opening (an address naming another segment opens « PR »),… »
- workbench - FR-13 — « « File » lists the project's tasks (`task-queue` BR-02) read again every 5 s:… »
- workbench - FR-14 — « « Ajouter une tâche » opens a form in the Atelier,… »
- workbench - FR-15 — « A task « En file » offers « Monter » and « Descendre »,… »
- workbench ~ FR-16 — « An idea's detail (FR-09) also offers « Mettre en file », which hands… » → « An idea's detail (FR-09) also offers « Confier au dev », which hands… » and « …with the toast « Idée confiée à l'agent dev : il la lance dans la file »; disabled as « Ajouter une tâche » is (FR-14), its reason on hover. » → « …with the toast « Idée confiée à l'agent dev : il la lance aussitôt », a refusal said in the toast « Idée non confiée : {raison} »; disabled while the project has no dev agent, « Démarre l'agent dev du projet (« Agent dev » dans Sessions live) pour lui confier des idées » on hover. »
- workbench ~ FR-10 — « …a refused or failed read, land, removal or change of the file is worded… » → « …a refused or failed read, land, removal or hand-off is worded… »

## Business decisions
- The parallel limit → gone: every launch starts at once, a dev agent's child included, the person managing how many run (the person's decision 1)
- Typed task → its Atelier input removed; the hand-off still takes any request, the bug monitor's fix requests using it (the person's decisions 1 and 2)
- The idea action → « Confier au dev », toast « … il la lance aussitôt » (the person's decision 2; « file » no longer exists)
- Atelier's segment on opening → « PR », as before 0.23; an address naming « File » opens « PR », so that old links still open the Atelier (the person's decision 1)
- `task-queue` → retired whole: the hand-off lives in `dev-agent` BR-10, one landing at a time in `session` BR-49 (the person's decisions 3 and 4)

## Technical defaults
- Route → `POST /v1/projects/{id}/dev-agent/work`, same body and answers (202 `{devAgentId}`, 409 `no_dev_agent`, `already_queued`, `bug_not_open`, `bug_fix_elsewhere`), the queue routes gone with no alias (only Selo Ops' web and its bug monitor prompt call it)
- `already_queued` → kept by name, now only for a bug whose work event waits unsent; once the child is launched, `bug_not_open` refuses another launch as before
- Migration → one SQL migration dropping `queue_tasks` and `queue_parallelism`, their rows lost (no other reader)
- Launch → `POST /v1/projects/{id}/sessions` answers 201 only, `QueuedSession`, the 202 and its own 409 `already_queued` gone from openapi (that code lives on the hand-off route alone); `GET /v1/sessions` loses `queued`
- Removed whole → the queue feature, the launch gate, the dequeue of the watch tick, the move of waiting children to a dev agent's successor, the dev agent's queue rule and the 202 line of its events, the web's « File » parts, task form, queue toast and « En file » rows
- The Atelier's dev agent → read from an existing read (the sessions list's project agents), `GET …/queue` going; « Bugs »' `seloOpsProject.devAgentId` kept
- Demo → harbor-mobile keeps its dev agent; its paused queue and queued child dropped

### Decided during build
- A bug's hand-off twice at once → checked and added in one change of the orchestrator events store, which serializes its changes (no per-project lock left)
- The launch's `isFromPerson` → dropped from the body (only the queue read it); the web stops sending it
- The hand-off body → schema `DevAgentWork`, its response `HandedWork`, in the sessions feature beside `POST …/dev-agent`
- `already_queued`'s words in a toast → « une correction de ce bug attend déjà l'agent dev » (« la file » no longer exists)
- « Confier au dev » while the sessions are not read yet → enabled (nothing known blocks it), as « Mettre en file » was while the queue was not read
- The demo's harbor-mobile → one idea in its ideas file (« Wi-Fi only sync »), so that the browser test hands an idea with « Confier au dev »

## Stages
1. api — `feat(remove-task-queue): api — drop the task queue and the parallel limit, hand-off at /dev-agent/work`
2. web — `feat(remove-task-queue): web — drop the File segment and queued rows, « Confier au dev »`

## Tests
- api: a dev agent's child starts at once (201) whatever runs; no route under `/queue`; the hand-off at the new route (202 and its event, 409 `no_dev_agent`, 409 `already_queued` while the event waits, `bug_not_open`); the migration drops both tables; `GET /v1/sessions` has no `queued`; the dev agent's instructions and events name no queue nor 202; the bug monitor's prompts name the new route; landings one at a time still (409 `landing_running`)
- web: the Atelier opens on « PR », an address with « File » too; « Confier au dev » hands the idea, disabled with no dev agent; « Bugs »' toast; no « En file » row
- browser (demo): harbor-mobile's Atelier with two segments, an idea handed with « Confier au dev »; Sessions live with no « En file »; « Bugs »' fix button; 1280 and 360 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [-] Browser test: 1280 px passed (two segments, `?tab=queue` opens « PR », an idea handed with its toast, disabled with no dev agent, no « En file » in Sessions live, « Bugs »' fix button); 360 px not run (the browser window would not resize)
- [x] Spec merged

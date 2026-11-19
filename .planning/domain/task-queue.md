# Task queue

What holds for a project's task queue, the sessions a project's dev agent asks for, started one after the other as places free, whatever the page: the Atelier's « File » (`workbench` FR-13) shows it.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `file` | `TaskQueue` | A project's tasks in their order and its « Tâches en parallèle ». |
| `tâche` | `Task` | One child session a dev agent asked for, « En file » or started, with its launch settings. |
| `place` | `slot` | Held by a task « En cours » or « À merger »; the places held count against « Tâches en parallèle ». |

## Business rules

- **BR-01** — A project's task queue is Selo Ops' own data, per project, kept across its restarts: its tasks in their order, each with its title (its request cut at 80 characters when it has none), its request, its launch settings (folder, command, auto mode, model, name, parent, bug, the « Action suivante » it comes from), its launcher (the dev agent that asked for it, or the person for a sous-session they add under it), its origin (a launch BR-04, or, for a task added before, typed, an idea `project` BR-08, a bug `bug-monitor` BR-06) and, once started, its session; and its « Tâches en parallèle », from 0 (« En pause ») to 5, 2 while never set; Selo Ops never writes it into the project's files, the ideas file and the bug list staying as they are.
- **BR-02** — A task is « En file » until started; « En cours » from its launch while its session works or waits on the person; « À merger » while its session's worktree has a landing entry (`project` BR-07), whatever its status; « Mergée » once that entry is gone and git records that worktree no more (its landing removed it); « À voir » once its session reads « Job done », « Tour terminé » or « Arrêtée », is archived or gone from the export with neither (a question left, a blueprint left to build, an error, an entry removed by hand), or its start failed, with the reason; a task « En cours » or « À merger » holds a place, the others none, so that the queue caps the works not yet on the base branch, not only the sessions running.
- **BR-03** — On each tick of its watch (`app` FR-15), while « Lancer les sessions en CLI » is on (`settings` BR-05), for each project holding fewer places than its « Tâches en parallèle », Selo Ops starts its first « En file » task through its launch (`session` BR-24) with its launch settings, one per project per tick, its parent named, its bug named while that bug is « ouvert » (`bug-monitor` BR-09); a typed task, an idea's or a bug's added before gets the project's checkout, auto mode, the command `/selo-flow:pilot {request} --worktree --questions none`, whatever the project's settings, the lane pilot picks or the selo options its request ends with (dropped), and its title as its name (`session` BR-37), going under the project's dev agent unless its bug is named (`dev-agent` BR-08), whose landings take its work as its entry comes (`dev-agent` BR-07), the Atelier's « Lancer le merge » doing it while none is recorded (`workbench` FR-11), one landing at a time per project (`session` BR-49); a start refused or failed puts the task « À voir » with its reason; lowering « Tâches en parallèle » stops no task; so that each task runs in the worktree its command names, never in the shared checkout, and merges stay serialized through landings.
- **BR-04** — A session the project's recorded dev agent is named as the parent of in its launch (`session` BR-38): a child it asks for (`session` BR-39, `dev-agent` BR-10), or a sous-session the person adds under it (`sessions-live` FR-102), goes through the project's task queue, added at its end with its launch settings; it starts at once while the project holds fewer places than its « Tâches en parallèle » and no task waits « En file » before it, else it waits « En file » (« En pause » keeping every one waiting) and Selo Ops answers its launcher with the task and its place in the order, which the dev agent tells the person, never launching it again; a bug's fix is refused while another fix of that bug is « En file » or holds a place. Every other launch (the launch recap with no dev agent named, an « Action suivante », « Faire un retour », another orchestrator's child, a session the dev agent adopts by `dev-agent` BR-08, a landing, the bug monitor and its analyses, an orchestrator, a dev agent) starts at once as `session` BR-24 says and holds no place, so that « Tâches en parallèle » caps the works the dev agent runs.

## Non-goals

- Rewriting the ideas file or the bug list: a task keeps its origin's key only.

Retired:

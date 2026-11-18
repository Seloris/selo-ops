# Task queue

What holds for a project's task queue, the works Selo Ops starts one after the other as places free, whatever the page: the Atelier's « File » (`workbench` FR-13) and « Mettre en file » on a bug (`bugs` FR-10) show it.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `file` | `TaskQueue` | A project's tasks in their order and its « Tâches en parallèle ». |
| `tâche` | `Task` | One work to start as a selo pilot. |
| `place` | `slot` | Held by a task « En cours » or « À merger »; the places held count against « Tâches en parallèle ». |

## Business rules

- **BR-01** — A project's task queue is Selo Ops' own data, per project, kept across its restarts: its tasks in their order, each with its title (its request cut at 80 characters when it has none), its request, its origin (typed, an idea `project` BR-08, a bug `bug-monitor` BR-06) and, once started, its session; and its « Tâches en parallèle », from 0 (« En pause ») to 5, 2 while never set; Selo Ops never writes it into the project's files, the ideas file and the bug list staying as they are.
- **BR-02** — A task is « En file » until started; « En cours » from its launch while its session works or waits on the person; « À merger » while its session's worktree has a landing entry (`project` BR-07), whatever its status; « Mergée » once that entry is gone and git records that worktree no more (its landing removed it); « À voir » once its session reads « Job done » or « Arrêtée », is archived or gone from the export with neither (a question left, a blueprint left to build, an error, an entry removed by hand), or its start failed, with the reason; a task « En cours » or « À merger » holds a place, the others none, so that the queue caps the works not yet on the base branch, not only the sessions running.
- **BR-03** — On each tick of its watch (`app` FR-15), while « Lancer les sessions en CLI » is on (`settings` BR-05), for each project holding fewer places than its « Tâches en parallèle », Selo Ops starts its first « En file » task through its launch (`session` BR-24), one per project per tick, in the project's checkout, in auto mode, its command always `/selo-flow:pilot {request} --worktree --questions none`, whatever the project's settings, the lane pilot picks or the selo options its request ends with (dropped), named after its title (`session` BR-37), naming its bug while that bug is « ouvert » (`bug-monitor` BR-07), else going under the project's dev agent (`dev-agent` BR-08), whose landings take its work as its entry comes (`dev-agent` BR-07), the Atelier's « Lancer le merge » doing it while none is recorded (`workbench` FR-11), one landing at a time per project (`session` BR-49); a start refused or failed puts the task « À voir » with its reason; lowering « Tâches en parallèle » stops no task; so that each task runs in a new worktree of its own, never in the shared checkout, and merges stay serialized through landings.

## Non-goals

- Rewriting the ideas file or the bug list: a task keeps its origin's key only.

Retired:

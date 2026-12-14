# Reflection

What holds for a work's reflection on every page, the look back a work's own session takes once its work is on its target branch, when something got in the way: its terms and its rules. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `Réflexion` | `reflection` | The look back of a work that met a blocking point, run by its own session once the work is on its target: a sheet, the notes it writes alone, the changes it proposes. |
| `Blocage` | `blocker` | What got in the way of a work: a question and how long it waited, a permission, a stop or an error, corrections asked in its review, a conflict at its merge. |
| `Amélioration à valider` | `proposal` | A change a reflection proposes (a project's file or the plugin's), waiting for the person's « Oui » or « Non ». |

## Business rules

- **BR-01** — A work landed by Selo Ops' landing gets one reflection once it is on its target branch, only when it met a blocking point Selo Ops knows (a question and how long it waited, a permission, a stop or an error, corrections or line comments asked in its review, a conflict at its merge) and its project's « Réflexion » is not « Non » (`settings` BR-27); with none, no reflection runs and nothing is written, the track's « Réflexion » reading « Réflexion : rien » (`session` BR-89).
- **BR-02** — Selo Ops sends the reflection, with the blocking points it knows, to the work's own session once the work is on its target, its worktree and branch kept while that session lives; the session adds what it saw itself (red suites, a command run again, a call a hook refused, a review finding left open) and nothing it did not; what it writes reaches the target as a landing of its own with `Review: none`, landed as any entry (`settings` BR-30); Selo Ops removes no worktree whose reflection is still due, and gives a reflection up, its worktree freed, once its session is archived or gone, after five sends that failed, or a day after the merge; while it is due or running, its session raises no push, no event to its parent and is not archived.
- **BR-03** — A reflection writes one sheet under `.planning/retros/`, what was meant, what happened, why they differ, what to keep and what to improve, each lesson with its evidence, its one destination and its status, committed with what it did alone, so that a blocking point that comes back shows in the history.
- **BR-04** — Under « Notes seule », a lesson that is only a note (the team memory, the technical debt, a known failing test) is written by the reflection itself, removing a stale memory entry when the file passes about 50; under « Tout proposé », those too are proposed; a lesson that changes what an agent does (a `CLAUDE.md`, a rule, a setting, a skill of the plugin) is always proposed.
- **BR-05** — A proposal waits for the person's « Oui » or « Non », as a research's (`researcher` BR-04, BR-05: its session « À valider », « à traiter »): « Oui » on a change of the project hands it to the project's dev agent (`dev-agent` BR-10), on a change of the plugin creates a « Dev » ticket in Selo Ops' own project (`ticket` BR-02), its fiche the proposal's text; a proposal the same as one still waiting from another work of the project is grouped with it (« Vu aussi sur {travail} »); it notifies the centre only, never by push, Windows nor sound.

Retired:

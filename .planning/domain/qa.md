# QA

What holds for a recette, a QA session Selo Ops starts for a project to test it in a browser and report what it found, whatever the page that shows it.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `Recette` | `qaRun` | One QA session Selo Ops starts for a project, testing it in a browser and ending with a report. |
| `Ciblée` | `targeted` | A recette testing what the person's text names. |
| `Libre` | `free` | A recette testing the whole app from its page specs, for about 30 minutes. |
| `Rapport` | `qa-report` | The recette's verdicts, one check per thing tested, in its session's last message. |

## Business rules

- **BR-01** — A recette is one session Selo Ops starts through its launch (`session` BR-24) on the person's request, for one project, in Claude Code's auto mode, named « {projet}/qa », with no parent, its first prompt selo's browser test (`/selo-flow:try`) with what to test and the recette's rules (BR-03); Selo Ops records it with its project, mode, request and start, kept for good, so that the person finds every recette of a project with its report.
- **BR-02** — A recette is « Ciblée », testing what the person's text names, or « Libre », testing the whole app from its page specs to find bugs, starting no new check 30 minutes after its start and then writing its report, so that a free recette reports within about half an hour.
- **BR-03** — A recette runs alone to its end: it asks the person nothing, edits no file of the project, commits nothing and starts no session; it tests the base branch as committed, in the project's worktree « qa » brought up to date with it (the worktree the person's text names, if any), on that worktree's slot, so that it never holds the base checkout's demo; a check it cannot run (the app not starting, no test account, the slot busy past selo's wait, no browser) is « Bloqué » with its reason.
- **BR-04** — Its last message ends with its report, before the done footer: a summary in French, then one check per thing tested, each with its title, its verdict « OK », « KO » or « Bloqué », the steps followed, the expected and observed results, its evidence (screenshots, console errors, text read) and, for a « KO », its severity « bloquant », « majeur » or « mineur », in the one fixed shape Selo Ops reads, so that every recette's feedback reads the same.
- **BR-05** — A recette reads « En cours » while its session works, « Terminée » once its session's last message holds a well-formed report, « Sans rapport » once its session reads « Job done » or « Arrêtée » without one, or has left the sessions for good (never once it is just not listed yet); a malformed report said as such.

## Non-goals

- A QA agent kept per project, a recette started by the dev agent or on a schedule, a recette that fixes what it finds, its findings written to the bug list (`bug-monitor` BR-05).

Retired:

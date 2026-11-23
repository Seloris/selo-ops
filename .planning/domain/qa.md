# QA

What holds for a recette, a QA session Selo Ops starts for a project to test it in a browser and report what it found, whatever the page that shows it.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `Recette` | `qaRun` | One QA session Selo Ops starts for a project, testing it in a browser and ending with a report; its type of work reads « recette » (`session` BR-22). |
| `Recette` (destination) | `qaTester` | The « Nouveau ticket » entry's session beside the ticket types (`workbench` FR-36), and the « Recette » category of the sessions list (`sessions-live` FR-137), that starts a recette: no session, switch nor reset of its own, only its model (`settings` BR-12) and the project's latest recette. |
| `Ciblée` | `targeted` | A recette testing what the person's text names. |
| `Libre` | `free` | A recette testing the whole app from its page specs, for about 30 minutes. |
| `Rapport` | `qa-report` | The recette's verdicts, one check per thing tested, in its session's last message. |

## Business rules

- **BR-01** — A recette is a session of its own Selo Ops starts on the person's request through its launch (`session` BR-24), in the project's checkout, in auto mode, with no parent, its first prompt selo's browser test (`/selo-flow:try`) with what to test and the recette's rules (BR-03); at most two recettes of a project run at once, a third refused while two are « En cours », and one is refused while « Lancer les sessions en CLI » is off; a launch Claude Code does not name records nothing; Selo Ops records it with its project, mode, request, start and worktree, kept for good, so that recettes run in parallel and the person finds every recette of a project with its report.
- **BR-02** — A recette is « Ciblée », testing what the person's text names, or « Libre », testing the whole app from its page specs to find bugs, starting no new check 30 minutes after its start and then writing its report, so that a free recette reports within about half an hour.
- **BR-03** — A recette runs alone to its end: it asks the person nothing, edits no file of the project, commits nothing and starts no session; it tests the base branch as committed, in the project's worktree « qa », or « qa-2 » while another running recette of the project holds « qa », brought up to date with it (the worktree the person's text names, if any), on that worktree's slot, so that it never holds the base checkout's demo nor another recette's; a check it cannot run (the app not starting, no test account, the slot busy past selo's wait, no browser) is « Bloqué » with its reason.
- **BR-04** — Its last message ends with its report, before the done footer: a summary in French of three lines at most, the same in the block Selo Ops reads, then one check per thing tested, each with its title, its verdict « OK », « KO » or « Bloqué », the steps followed, the expected and observed results, its evidence (screenshots, console errors, text read) and, for a « KO », its severity « bloquant », « majeur » or « mineur », in the one fixed shape Selo Ops reads, so that every recette's feedback reads the same.
- **BR-05** — A recette reads « En cours » while its session works, « Terminée » once its session's reply holds a well-formed report, « Sans rapport » once that reply ends without one, the session reads « Arrêtée », or has left the sessions for good (never once it is just not listed yet); a malformed report said as such.
- **BR-07** — A recette may name a model (`workbench` FR-39, FR-41): its session starts on that model, « Modèle du qa-tester » left as it is; a recette naming none starts on that setting (`session` BR-50).

## Non-goals

- A recette started by the dev agent or on a schedule, a recette that fixes what it finds, its findings written to the bug list (`bug-monitor` BR-05).

Retired: BR-06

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

- **BR-01** — A recette is one request Selo Ops sends, on the person's request, to the project's qa-tester (BR-06), waking it, one recette at a time per project, a second refused while one is « En cours », its prompt selo's browser test (`/selo-flow:try`) with what to test and the recette's rules (BR-03); Selo Ops records it with its project, mode, request and start, kept for good, so that the person finds every recette of a project with its report.
- **BR-02** — A recette is « Ciblée », testing what the person's text names, or « Libre », testing the whole app from its page specs to find bugs, starting no new check 30 minutes after its start and then writing its report, so that a free recette reports within about half an hour.
- **BR-03** — A recette runs alone to its end: it asks the person nothing, edits no file of the project, commits nothing and starts no session; it tests the base branch as committed, in the project's worktree « qa » brought up to date with it (the worktree the person's text names, if any), on that worktree's slot, so that it never holds the base checkout's demo; a check it cannot run (the app not starting, no test account, the slot busy past selo's wait, no browser) is « Bloqué » with its reason.
- **BR-04** — Its last message ends with its report, before the done footer: a summary in French, then one check per thing tested, each with its title, its verdict « OK », « KO » or « Bloqué », the steps followed, the expected and observed results, its evidence (screenshots, console errors, text read) and, for a « KO », its severity « bloquant », « majeur » or « mineur », in the one fixed shape Selo Ops reads, so that every recette's feedback reads the same.
- **BR-05** — A recette reads « En cours » while its session works, « Terminée » once the qa-tester's reply to it holds a well-formed report, « Sans rapport » once that reply ends without one, the session reads « Arrêtée », or has left the sessions for good (never once it is just not listed yet); a malformed report said as such.
- **BR-06** — A project's qa-tester is a CLI session Selo Ops starts in the project's checkout, in auto mode, named « {projet}/qa-tester », kept as the researcher is (`researcher` BR-01) and asleep, woken and reset as it is (`researcher` BR-02), woken by a recette or its switch, stopped and switched off again once its recette reads « Terminée » or « Sans rapport ».
- **BR-07** — A recette may name a model (`workbench` FR-39, FR-41): the qa-tester's session runs it on that model, resumed when it was started on that model, else started anew with it as its reset does (`researcher` BR-02, a resume taking no option, `session` BR-29), « Modèle du qa-tester » left as it is; a recette naming none runs on that setting.

## Non-goals

- A recette started by the dev agent or on a schedule, a recette that fixes what it finds, its findings written to the bug list (`bug-monitor` BR-05).

Retired:

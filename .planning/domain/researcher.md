# Researcher

What holds for a project's researches on every page, the sessions Selo Ops starts to answer the project's questions: their terms and their rules. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `Recherche` | `research` | A session Selo Ops starts for one question of a project (`question` BR-01), read-only, that answers it and stops; its type of work reads « recherche » (`session` BR-22). |
| `Recherche` (destination) | `researcher` | The launcher's entry beside the project's agents (`workbench` FR-36), and the « Recherche » category of the sessions list (`sessions-live` FR-137), that starts a research: no session, switch nor reset of its own, only its model (`settings` BR-12) and the proposals waiting (BR-05). |
| `Proposition` | `proposal` | A development, an idea or a bug a research proposes with its answer, waiting for the person's « Oui » or « Non ». |

## Business rules

- **BR-03** — A research's instructions: it reads and searches the project and may search the web, writes no file, starts no session and commits nothing; it answers in French, its reply ending in one fixed shape Selo Ops reads, the question's id, the answer, then its proposals (none when the answer suffices), each a kind, a title and a text: « Développement » when it found development to do, else « Idée » or « Bug », « Bug » only in Selo Ops' own project (`bug-monitor` BR-05), a defect elsewhere being a « Développement ».
- **BR-04** — A proposal waits for the person's « Oui » or « Non », kept with its question: « Oui » on a « Développement » hands its title and text to the project's dev agent (`dev-agent` BR-10) and reads « Envoyée à {projet}/dev »; on an « Idée » appends it to the project's ideas under « app » (`project` BR-08) and reads « Notée dans les idées »; on a « Bug » adds an « ouvert » entry to the bug list (`bug-monitor` BR-06), found in the research's session, and reads « Notée dans les bugs · {id} »; « Non » reads « Refusée »; a refused « Oui » keeps it waiting, its reason said.
- **BR-05** — While a proposal of a research waits, that research's session reads « À valider » once its turn or its job is over (in place of « Tour terminé », « Job done », « Commit à valider » or « Arrêtée »), closed or not, and is « à traiter » (`session` BR-04); « Recherche » reads « À valider » with the project's count while any waits, else « Disponible », so that the person sees and is told (`app` FR-05) that a proposal needs their yes.
- **BR-06** — Every question (`question` BR-01) is answered by a research of its own: Selo Ops starts it at once through its launch (`session` BR-24) in the project's checkout, in auto mode, read-only, on « Modèle du researcher » (`settings` BR-12), its first prompt the instructions (BR-03) then the question, with no parent, refused while « Lancer les sessions en CLI » is off; a launch Claude Code does not name fails the question; it is never resumed nor stopped once it answered; any number run at once, so that each question is a session of its own and questions run in parallel.

Retired: BR-01, BR-02

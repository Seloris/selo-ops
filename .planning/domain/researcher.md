# Researcher

What holds for a project's researcher on every page, the agent Selo Ops keeps per project to answer its questions and research: its terms and its rules. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `researcher` | `researcher` | The CLI session Selo Ops keeps per project, asleep by default, that answers the project's questions and research. |
| `Proposition` | `proposal` | A development, an idea or a bug the researcher proposes with its answer, waiting for the person's « Oui » or « Non ». |

## Business rules

- **BR-01** — A project's researcher is a CLI session (`session` BR-25) Selo Ops starts in the project's checkout (`project` BR-01), in Claude Code's auto mode, its instructions (BR-03) as its first prompt, named « {projet}/researcher », at most one per project, recorded in Selo Ops' own data and kept as a dev agent is (`dev-agent` BR-01), its `/clear` followed as a dev agent's (`dev-agent` BR-05), so that the person has one interlocutor for the project's questions and research.
- **BR-02** — It sleeps by default: its switch is off while never set and it reads « En veille »; a question (`question` BR-01) or the person's switch wakes it, Selo Ops resuming its session, else starting one (started fresh, as a reset, once its context passes 150 000 tokens), refused while « Lancer les sessions en CLI » is off (`settings` BR-05); it answers the project's questions one at a time, oldest first, and once no question waits for it Selo Ops stops its session and turns its switch off again; reset as a dev agent's (`dev-agent` BR-06).
- **BR-03** — Its instructions: it reads and searches the project and may search the web, writes no file, starts no session and commits nothing; it answers in French, its reply to a question ending in one fixed shape Selo Ops reads, the question's id, the answer, then its proposals (none when the answer suffices), each a kind, a title and a text: « Développement » when it found development to do, else « Idée » or « Bug », « Bug » only in Selo Ops' own project (`bug-monitor` BR-05), a defect elsewhere being a « Développement ».
- **BR-04** — A proposal waits for the person's « Oui » or « Non », kept with its question: « Oui » on a « Développement » hands its title and text to the project's dev agent (`dev-agent` BR-10) and reads « Envoyée à {projet}/dev »; on an « Idée » appends it to the project's ideas under « app » (`project` BR-08) and reads « Notée dans les idées »; on a « Bug » adds an « ouvert » entry to the bug list (`bug-monitor` BR-06), found in the researcher's session, and reads « Notée dans les bugs · {id} »; « Non » reads « Refusée »; a refused « Oui » keeps it waiting, its reason said.
- **BR-05** — While a proposal of its project waits, the researcher's session reads « À valider » in place of « En veille », « En pause » or « En attente », and is « à traiter » (`session` BR-04), so that the person sees and is told (`app` FR-05) that a proposal needs their yes.
- **BR-06** — A research (`sessions-live` FR-135) is a question on the whole project (`question` BR-01, BR-03) answered by its own sub-session of the researcher (`session` BR-38), never by the researcher's session: Selo Ops starts it through its launch (`session` BR-24) in the project's checkout, in auto mode, read-only, on « Modèle du researcher » (`settings` BR-12), its first prompt the researcher's instructions (BR-03) then the question, refused while « Lancer les sessions en CLI » is off; its reply reads as the researcher's (`question` BR-04, its proposals BR-04), shown with the project's questions (`sessions-live` FR-130); the researcher, started first when none is recorded, its switch left as it is, reads « En cours » while it runs (`session` BR-44), the questions waiting for it (BR-02), so that each research is a session of its own under the researcher.

Retired:

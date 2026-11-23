# Ticket

What holds for a project's tickets on every page: its terms and its rules. Pages cite these `BR` ids, never restate them; the Dashboard Projet's board shows them (`workbench` FR-42 to FR-49, FR-52).

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `ticket` | `Ticket` | One thing to do on a project, numbered in the project (« #58 »): a development, an idea or a bug. |
| `type` | `type` | « Dev » (`dev`), « Idée » (`idea`) or « Bug » (`bug`). |
| `statut` | `status` | « À trier » (`new`), « Accepté » (`accepted`), « En cours » (`in_progress`), « Prêt à merger » (`ready`), « Livré » (`done`), « Archivé » (`archived`). |
| `fiche` | `fields` | The type's own texts: a dev's description and size, an idea's text and scope, a bug's steps, expected and observed results, place and evidence. |
| `saisie auto` | `intake: auto` | A ticket written from a free text, its type and fiche suggested by Claude. |

## Business rules

- **BR-01** — A project's tickets are its `.planning/tickets.json`, in its base checkout (`project` BR-01), with the project's next number; Selo Ops reads it and writes it, read again before each write so that a ticket written meanwhile is kept, an entry it cannot read kept as it is and skipped, and never commits it; a file that is not a tickets file is refused, never overwritten. A ticket's number is never given twice in a project.
- **BR-02** — A ticket has a type, a status, a title (one line, 200 characters at most) and its fiche; a type switched keeps the fiche's other texts, so that switching back finds them. A dev ticket gets its size as a to-do item does (`todo` BR-02, BR-03) once it is created or becomes a dev, a size the person chooses winning.
- **BR-03** — « Nouveau ticket » in Auto sends the text typed (2000 characters at most) to one headless Claude Code run with no tool, outside any project, on « Modèle de saisie » (`settings` BR-14), which answers a type, its reason, a title and the type's fiche in French; a run that fails, answers out of shape or lasts more than 20 s gives no suggestion, the text kept for a manual entry. The ticket keeps the text typed, the type suggested and the tokens of the run whose suggestion it was created from (input, cache read, cache write and output, every model of the run summed, as its result reports them); a ticket created from no suggestion, or from a run that reports none, keeps no tokens.
- **BR-04** — The ideas of `.planning/ideas.md` (`project` BR-08), the to-do items of `.planning/todo.md` (`todo` BR-01) and, in Selo Ops' own project only, the bugs of the bug list (`bug-monitor` BR-06) are read as tickets on each read of the board, each once, with the next number: an idea as « Idée · À trier », a to-do item as « Dev · Accepté », « En cours » once launched (`todo` BR-04), with its size, a bug as « Bug » in the status its own maps to (BR-05); those files are never rewritten for a ticket, so that whatever writes them (an agent, the multi-action input, a research's « Oui », the bug monitor) shows on the board.
- **BR-05** — A bug of the bug list moves its ticket: « lancé » to « En cours », « corrigé » to « Livré », « écarté » to « Archivé », « ouvert » leaving it where it is, unless the person set the ticket's status (BR-07).
- **BR-06** — « Lancer un dev » and « Lancer la correction » hand a dev or bug ticket to the project's dev agent (`dev-agent` BR-10) once, its title prefixed with its number and its fiche as the request (a bug's asked to be reproduced first, a bug of the bug list naming that bug, a bug reported from a session (BR-12) naming that session's id so that the dev agent reads it through Selo Ops), its number travelling with the work so that the session the dev agent starts for it names the ticket in its launch; the ticket then reads « En cours » and records that session; an idea is accepted as a dev ticket before it is launched.
- **BR-07** — A ticket's status moves on its own: « En cours » once handed (BR-06), « Prêt à merger » while a landing entry (`project` BR-07) of the session it recorded waits, « Échec » and « Orphelin » included, « Livré » once that session's work is in the changelog (`project` BR-11's link), kept with its landing commit; the person's status set by hand (a drag, the detail's menu) wins over every link until the ticket is launched again.
- **BR-08** — A landing entry or a landed work no ticket recorded the session of shows on the board as a Dev card of its own, with no number, its origin « session », its title the entry's subject.
- **BR-09** — A ticket keeps its history: created (with its status), type switched, status moved, edited, launched, its session, its landing, its research, each with its date.
- **BR-10** — « Approfondir (recherche) » on an idea starts a research (`researcher` BR-06) on the idea's title and text, its session recorded on the ticket, once or again.
- **BR-11** — A session is linked to a ticket when the ticket recorded it: its dev session (BR-06), its research (BR-10, BR-12), and those of its earlier launches its history keeps (BR-09); a session several tickets recorded is linked to the one that recorded it last.
- **BR-12** — A bug research that ends (`researcher` BR-07) creates one « Bug · Accepté » ticket in the project of the session reported, with the next number: its title and fiche (steps, expected and observed results, place, evidence) from the research's reply, the person's text kept as the text typed, the session reported and the research's session recorded, its origin « retour de bug »; a research that fails or answers out of shape still creates it, its title the person's text cut at a word before 200 characters, its observed result the whole text, the failure in its history (BR-09), so that no report is lost and its fix is launched (BR-06) from the board without sorting it.

Retired:

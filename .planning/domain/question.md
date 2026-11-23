# Question

What holds for a question asked of a project on every page: its terms and its rules. Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `question` | `Question` | A question asked of one project, about one of its files or the whole project, and the answer its research gives it (`researcher` BR-06). |
| `préréglage` | `preset` | A ready-made question on a file: « Explique-moi vite ». |
| `cible` | `target` | What a question is about: a blueprint, a page spec, a domain sheet, all the specs, or the whole project. |

## Business rules

- **BR-01** — A question is asked of one project, about one of its blueprints, page specs or domain sheets, about all its page specs and domain sheets together, or about the whole project; a research of its own answers it (`researcher` BR-06), the question naming its file's path in the checkout holding it, so that questions run in parallel.
- **BR-03** — A question on a file is the preset « Explique-moi vite » (what the file says and why, briefly, in plain words) or a free text; a question on all the specs or on the whole project is a free text; a free text is trimmed and holds 1 to 2000 characters; the answer is written in French.
- **BR-04** — A question is « En file » until its research starts (one asked before each question had its own, started on Selo Ops' next read), « En cours » while its research answers it, then « Répondu » with its answer, its proposals (`researcher` BR-04), its model, its duration and its tokens by kind (« Entrée », « Cache lu », « Cache écrit », « Sortie », all the run's models together, as the run reports them; none for an answer kept without them), or « Échec » with its reason: a research that could not start, unanswered 15 minutes into its turn (its session stopped), a research stopped in error, or a reply without the fixed shape (`researcher` BR-03).
- **BR-06** — Questions and their answers are Selo Ops' own data (`session` BR-01), kept per project and per file until the person deletes one, even once the file is gone; deleting a question « En cours » leaves its answer unread.

## Non-goals

- A conversation: one question gets one answer, with no follow-up and no answer shown while it is written.

Retired: BR-02, BR-05

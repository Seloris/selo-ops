# Worker

What holds for Selo Ops' workers, whatever the page: background sessions Selo Ops keeps open for one purpose of its own. A worker shows in Sessions live as a CLI session under the name Selo Ops gives it (BR-09), its switch in « Réglages » › « Lancement ». Pages cite these `BR` ids, never restate them.

## Glossary

| Business term | Identifier | Business meaning |
|---|---|---|
| `worker` | `worker` | A CLI session Selo Ops keeps open for one purpose. |
| `Vérificateur` | `WORKER_TITLE` | The worker that checks how ended sessions went and proposes fixes to Selo Ops. |
| `événement` | `WorkerEvent` | A session that entered « Job done », or « Arrêtée » not by Selo Ops, sent to the worker. |
| `journal des propositions` | `logFile` | The worker's list of the fixes it proposed, with their outcome. |

## Business rules

- **BR-01** — A worker is a CLI session (`session` BR-25) Selo Ops keeps open for one purpose, started in Selo Ops' own checkout (the repository the running API comes from), in Claude Code's auto mode, Remote Control named « {projet} · Worker Vérificateur »; Selo Ops has one worker, the « Vérificateur », which checks how ended sessions went so that Selo Ops finds its own fixes.
- **BR-02** — The Vérificateur runs while « Worker de vérification » and « Lancer les sessions en CLI » are both on (`settings` BR-05): Selo Ops starts it, its purpose and its events as its first prompt, when it has events (BR-03) and no worker session that is open, not stopped and not archived, so that archiving it starts a fresh one; it stops it (`session` BR-26) once either switch goes off.
- **BR-03** — An event is a session of any project, other than the worker's own, whose state enters « Job done », or « Arrêtée » unless Selo Ops stopped it (`session` BR-26), as Selo Ops' watch reads it (`app` FR-15); events are kept by Selo Ops and sent together, oldest first, as one batch, in one prompt that restates the worker's purpose, as soon as the worker can be resumed (the states of `session` BR-28), each with its session's id, project, folder, state, request and transcript; a state entered while Selo Ops is not running is no event.
- **BR-04** — For each event the worker reads the session's transcript and export file, read-only, and drafts a fix proposal when an error points to Selo Ops (a wrong state, a missed question or turn end, a hook or export failure, a page that breaks); a session that went well, or whose failure lies in its own project's work, gets none; the worker writes no file but its proposal log (BR-08) and commits nothing itself.
- **BR-05** — With proposals, the worker asks « Lesquelles lancer ? » through Claude Code's question dialog, one option per proposal, several allowed, which raises a notification on every registered device whatever the bell checks (`app` FR-05); each chosen proposal starts as its own sub-session through Selo Ops' launch (`session` BR-24), the worker named as its parent (`session` BR-38), `/selo-flow:pilot {proposal} --autonomous` in Selo Ops' checkout, in auto mode; never one the person did not choose; with no proposal, its turn ends with no question.
- **BR-06** — The question reaches Selo Ops only while the phone mode is on and until its delay (`session` BR-32, `settings` BR-06); otherwise it shows in Claude Code's dialog of the background session, through the Claude app or Remote Control, and meanwhile the worker cannot be resumed: new events wait in its queue.
- **BR-07** — Once a batch is handled (its turn ended with no question, or the person's answer taken and the chosen sub-sessions started), Selo Ops empties the worker's context before the next batch: it archives that worker session (stopped first, `session` BR-26) and starts a fresh one, so that each batch costs the same and no past worker stays listed; a batch never waits on a context to shrink, and the worker keeps nothing of a past batch but its proposal log (BR-08).
- **BR-08** — The worker keeps a proposal log in Selo Ops' own data, one line per proposal with its date and its outcome (« proposée », « lancée », « refusée »), written before its turn ends; it reads the log at the start of each batch and never proposes again a fix that is « lancée » or « refusée », so that an emptied worker does not ask the same question twice.
- **BR-09** — Selo Ops names each worker session it starts « Worker Vérificateur » (`session` BR-37) as soon as Claude Code gives its session id, so that Sessions live shows that name as its title in place of its long first prompt (`sessions-live` FR-86), archived past workers included; the person renames it or clears it as any other name.
- **BR-10** — Selo Ops records each worker session it starts as a run of the « Vérificateur », as soon as Claude Code gives its session id, and keeps that record for good, whatever the session's name, so that Sessions live tells the worker's runs from the other sessions (`sessions-live` FR-93).

## Non-goals

- A page of workers, or a second worker: one worker, shown among the sessions, until a second one is needed.
- Fixes to the projects Selo Ops watches: the worker proposes fixes to Selo Ops only.

Retired:

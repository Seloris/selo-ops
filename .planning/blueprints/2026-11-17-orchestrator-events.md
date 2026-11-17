# Orchestrator events

Pages: none · Domain: `session` · Components: `api`

## Spec delta
- session + BR-41 — Selo Ops records a session as an orchestrator when its launch starts one (BR-39), once Claude Code names its id (BR-24), and keeps that for good; an event is a state one of an orchestrator's own children (BR-38) enters as Selo Ops' watch reads it (`app` FR-15): « Job done » (the archive that follows, BR-40, being none), « Attend ta réponse », « Attend ta permission », « Commit à valider », « Tour terminé », or « Arrêtée » other than by Selo Ops' stop (BR-26); it holds the child's id, that state, and the child's request, question and recap as read then; a state entered while Selo Ops is not running is no event.
- session + BR-42 — Selo Ops keeps an orchestrator's events in its own data, across its restarts, until it sends them: as soon as the orchestrator can be resumed (BR-28), oldest first, as one prompt through the reply path (BR-29), each text cut short and those that no longer fit its 20 000 characters left for the next one, so that the orchestrator reports to the person without being asked; that prompt informs the orchestrator alone and answers no child; a resume that fails keeps them for a later try, and an orchestrator archived, closed or gone loses its events.
- session ~ BR-01 — « names, parent links, session links, … to resume a CLI one with the person's reply (BR-28) » → « names, parent links, orchestrators and their events not sent yet (BR-42), session links, … to resume a CLI one with the person's reply or an orchestrator's events (BR-28) »
- session ~ BR-28 — « or when an orchestrator relays to its own child the reply the person gave it (BR-39), while … whose current run is still the one the page, or the orchestrator, last read » → « or when an orchestrator relays to its own child the reply the person gave it (BR-39), or to send an orchestrator its events (BR-42), while … whose current run is still the one the page, the orchestrator or Selo Ops' watch last read »
- session ~ BR-29 — « the prompt is trimmed, 1 to 2000 characters, » → « the prompt is trimmed, 1 to 2000 characters (an orchestrator's events, BR-42: at most 20 000), »
- session ~ BR-39 — « never an answer the person did not give; Selo Ops never resumes it on a child's end. » → « never an answer the person did not give; on Selo Ops' prompt of its events (BR-42) it tells the person briefly what is done and what waits on them, and relays nothing the person did not say. »

## Business decisions
- Which states are events? → « Job done », though Selo Ops archives the child right after (the archive tells the orchestrator nothing new); every state where the child waits on the person (« Attend ta réponse », « Attend ta permission », « Commit à valider »: the request's « a wait or a commit question », a permission being a wait as BR-30 says); « Arrêtée » unless Selo Ops stopped it (its own stop or archive is no news); « Tour terminé », « En cours » and « Bloquée au démarrage » are none (not in the request).
- Whose children? → The orchestrator's own (`parentId`), however linked; no other session's (BR-39's scope).
- Selo Ops restarts? → The queue is kept; a state entered while Selo Ops is down is no event, as BR-40 (the watch's first read is a baseline).
- How often is it resumed? → Once per batch: one prompt, all events queued, BR-28's one reply per run; events queued meanwhile wait for the next run.
- May the prompt make it act on a child? → No: it informs; the orchestrator relays only what the person says (BR-39).

### Decided during build
- Is « Tour terminé » an event? → Yes, against the approved « « Tour terminé », « En cours » and « Bloquée au démarrage » are none (not in the request) »: BR-41's list « « Job done » (…), « Attend ta réponse », « Attend ta permission », « Commit à valider », or « Arrêtée » other than by Selo Ops' stop (BR-26) » now holds « Tour terminé » before « Arrêtée » (an autonomous `pilot` child that stops on a blocker or an open question ends its turn without the done footer, which reads « Tour terminé »; without it the orchestrator never hears of its children's stops, the main case it must report). Written into the `+ BR-41` line itself: BR-41 is not in the spec yet, so a `~ BR-41` line would read `missing` at the merge.
- A batch still over 20 000 characters once its texts are cut? → The oldest events that fit go, the rest stay queued for the next resume; each text is cut so that one event always fits, so a batch never stalls (nothing lost, oldest first kept, as « events queued meanwhile wait for the next run »). BR-42's « all of them at once, oldest first, as one prompt through the reply path (BR-29), » now reads « oldest first, as one prompt through the reply path (BR-29), each text cut short and those that no longer fit its 20 000 characters left for the next one, »; written into the `+ BR-42` line for the same reason.

## Technical defaults
- Orchestrator record → a table of its own, written at launch next to the parent link once the session id is known, a failure logged, the session started anyway; an orchestrator launched before this lands, or whose id the launch did not return, gets no events (nothing tells it apart).
- Queue → one `app_settings` entry read with a zod fallback, as the removed worker's (`git show 130fd8b`); events snapshot at entry; an orchestrator's events dropped once it is archived, closed or missing from two reads in a row.
- Feed → on the watch tick, from the push watch's changed sessions, before the archive of the children done (BR-40) in the same tick.
- Resume → through the session service's reply with the run id the tick read (same refusals); not awaited by the tick, so no push waits on a stop; one in flight per orchestrator; the sent events leave the queue once it returns; a failure retries a minute later, never every tick; CLI mode off keeps them.
- Prompt → opens with one French line (it becomes the orchestrator's row request, as any reply does: a name, BR-37, keeps a stable title), then the events in English, contract state ids; each text cut, the whole at most 20 000 characters, the launch command's bound (argv, no shell); the route's 2000 stays the person's.
- Instructions → one more step in the orchestrator instructions: what such a prompt is and what to do with it.
- Web, desktop, handoff → none: no contract changes.

### Decided during build
- Table → `session_orchestrators` (session id, launch time), migration `0020_session_orchestrators` generated.
- Queue writes → every read-modify-write of the `app_settings` entry chained in the service, so that a resume's return never overwrites events the tick queued meanwhile; the sent events removed only while still first in the queue; written only when it changed.
- Retry and missing reads → in memory per watch, the in-flight resume per service; a restart retries at once.
- CLI mode off → checked before any reply, quietly, so that no refusal is logged each tick.
- Prompt texts → each flattened to one line, the request cut at 300 characters, the question and the recap at 1 500, an id at 200 (never in practice): the header and one event always fit.
- Instructions → step 5, after the language step: the prompt's French title, what it is, what to tell the person.
- Events tick → its failure logged and swallowed, so that the children done are still archived in the same tick (review).

## Stages
1. api — `feat(orchestrator-events): api — an orchestrator told of its children's states`

## Tests
- api: an orchestrator launch with a session id is recorded, one without or a plain launch is not; on the tick, a child entering each event state (« Tour terminé » included) queues one event and resumes its orchestrator once, the prompt holding id, state, request, question, recap, oldest first; « Arrêtée » by Selo Ops, « En cours », a non-orchestrator's child, the baseline: none; an event queued while a resume is under way stays; a « Job done » child still archived (BR-40); an orchestrator that cannot be resumed keeps its events until it can; a new watch (restart) still sends them; a failed resume keeps them and waits a minute; an archived or closed orchestrator loses them; texts cut, the prompt under 20 000; the instructions carry the new step.

## Progress
- [x] Stage 1 — api
- [x] Review
- [ ] Spec merged

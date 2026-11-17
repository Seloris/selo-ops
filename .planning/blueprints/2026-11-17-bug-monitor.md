# Bug monitor

Pages: none (« Réglages » of `app`) · Domain: `bug-monitor` (new), `session`, `settings`, `app` · Components: `api`, `web`

## Spec delta
- bug-monitor + BR-01 — The bug monitor is one CLI session (`session` BR-25) Selo Ops starts in its own checkout (the repository the running API comes from), in Claude Code's auto mode, its instructions as its first prompt, named « Moniteur de bugs » (`session` BR-37); Selo Ops records it and keeps it for good: it never stops, archives, clears nor replaces it on its own, its context growing being left to Claude Code (its compaction, the person's `/clear`), so that the person follows one session and talks to it at any time, as to any CLI session.
- bug-monitor + BR-02 — Selo Ops starts the monitor while « Moniteur de bugs » and « Lancer les sessions en CLI » are both on (`settings` BR-05) and none is recorded; switched off, the recorded monitor gets no events and stays as it is, and switched on again it is the same one; Selo Ops forgets it, and starts a new one, only once the person archived it or once it is missing from the export two reads in a row.
- bug-monitor + BR-03 — An event is a session of any project, other than the monitor, whose state enters « Job done » as Selo Ops' watch reads it (`app` FR-15) while « Moniteur de bugs » is on; it holds the session's id, project, folder, request and recap as read then; a state entered while Selo Ops is not running or the switch is off is no event.
- bug-monitor + BR-04 — Selo Ops keeps the monitor's events in its own data, across its restarts, until it sends them as it sends an orchestrator's (`session` BR-42): as soon as the monitor can be resumed (`session` BR-28), open or closed in Claude Code, oldest first, as one prompt through the reply path (`session` BR-29) that restates where the bug list is, cut to its 20 000 characters, the rest left for the next one; a failed resume keeps them for a later try, a stop the person made holds them until the person resumes it, and a new monitor (BR-02) gets those not sent.
- bug-monitor + BR-05 — For each event the monitor reads the session and its conversation through Selo Ops, read-only, and adds one entry to the bug list (BR-06) per bug it finds: a defect the session met and left unfixed, or a failure of selo or Selo Ops while it ran (a wrong state, a hook or export failure, a broken step); a bug the list already holds as « ouvert » is not added again, and a session that went well adds none; the monitor writes nothing but new entries, fixes nothing, starts no session and commits nothing.
- bug-monitor + BR-06 — The bug list holds one entry per bug, never rewritten by the monitor once written: a stable id, its status (« ouvert » when written; « lancé », « corrigé » and « écarté » set later by the person), its project (the project of the export, `project` BR-01, where its fix belongs, none when it is none of them), the session it was found in, a title, a description with its evidence, a prompt for `/selo-flow:pilot` that would fix it, and its dates of creation and of last change, so that a screen can list the bugs and launch each fix as a session.
- bug-monitor + Non-goal: « The screen that lists the bugs and launches their fixes: the monitor only writes the list. »
- bug-monitor + Non-goal: « A monitor that fixes or launches anything, or several monitors. »
- session ~ BR-01 — « orchestrators and their events not sent yet (BR-42), session links, … to resume a CLI one with the person's reply or an orchestrator's events (BR-28) » → « orchestrators and their events not sent yet (BR-42), the bug monitor and its events not sent yet (`bug-monitor` BR-04), session links, … to resume a CLI one with the person's reply, an orchestrator's or the bug monitor's events (BR-28) »
- session ~ BR-24 — « (`sessions-live` FR-66), or for an orchestrator, the child sessions it asks for (BR-39), while » → « (`sessions-live` FR-66), for an orchestrator, the child sessions it asks for (BR-39), or the bug monitor (`bug-monitor` BR-02), while »
- session ~ BR-28 — « or to send an orchestrator its events (BR-42), while … and only an open CLI session of the export (BR-25), not archived, » → « or to send an orchestrator its events (BR-42) or the bug monitor its events (`bug-monitor` BR-04), while … and only a CLI session of the export (BR-25) that is open (the bug monitor open or closed, `bug-monitor` BR-04), not archived, »
- session ~ BR-29 — « (an orchestrator's events, BR-42: at most 20 000) » → « (an orchestrator's or the bug monitor's events, BR-42, `bug-monitor` BR-04: at most 20 000) »
- session ~ BR-37 — « A session holds at most one name, the one the person gives it, plain text » → « A session holds at most one name, the one the person gives it or the one Selo Ops gives the bug monitor (`bug-monitor` BR-01), plain text »
- settings ~ BR-05 — « « Lancer les sessions en CLI », the phone mode and its delay (`session` BR-32) are settings of Selo Ops itself, … the first off by default, kept in its own data; » → « « Lancer les sessions en CLI », « Moniteur de bugs » (`bug-monitor` BR-02), the phone mode and its delay (`session` BR-32) are settings of Selo Ops itself, never in Claude Code's settings file (BR-01), the same for every browser that opens this Selo Ops: the first two off by default, kept in its own data; »
- app ~ FR-13 — « Remote Control activé », saved with the others by « Enregistrer » (FR-11) » → « Remote Control activé », then the switch « Moniteur de bugs » and « Une session de fond, toujours la même, analyse chaque session « Job done » et note les bugs trouvés ; parle-lui quand tu veux », disabled while the first is off (`settings` BR-05, `bug-monitor` BR-02), both saved with the others by « Enregistrer » (FR-11) »

## Business decisions
- One session for good → started when switched on (talkable at once), never stopped, archived or swapped by Selo Ops; switched off it only stops being fed; replaced only after the person archives it (the old worker's swap after each batch, `worker` BR-07, is what made it impossible to follow).
- What is an event? → « Job done » of any session but the monitor's own, nothing else (the request; « Arrêtée » and « Tour terminé » left out).
- Which bugs? → Any project's: what the session left broken, and selo or Selo Ops failures, each tagged with the project its fix belongs to (the later screen launches the fix there); no second entry for a bug still « ouvert ».
- Where is the list? → One JSON file per bug in `.claude/local/bugs/` of Selo Ops' checkout, the file named by its id (git-ignored: never in any session's `git status`; the monitor's own folder, so auto mode writes it without leaving it; one file per entry, written once by the monitor, so that the later screen changing a status never races the monitor's writes, and a malformed write costs one bug, not the list).
- How is it seen? → A CLI session named « Moniteur de bugs » in Sessions live, its switch in « Réglages » › « Lancement », off by default; no page (the launch screen is the next work).

### Decided during build
- Events queued before the switch went off? → Kept, sent once it is on again (BR-04 keeps them until sent; BR-02 « gets no events » read as none sent while off).
- A closed monitor in Sessions live? → « Répondre » is offered on it too (BR-28: the monitor open or closed is resumable, for the person as for Selo Ops).
- « Moniteur de bugs » on, « Lancer les sessions en CLI » off? → « Job done » still queued (BR-03 names the monitor's switch alone), no start and no send until the CLI mode is on.

## Technical defaults
- Record and queue → one `app_settings` entry (monitor session id, events), zod fallback, no table nor migration; the switch in the settings route and contract (`seloOps.bugMonitor`), handoff regenerated.
- Reuse → `sessions.orchestrators.ts`' queue, cut, bound, retry and in-flight guard serve a second recipient (its header and its resume rule), not a copy; fed on the same watch tick.
- Closed monitor → resumed by id as BR-29 does, since Claude Code ends an idle background process (`session` BR-25) and that is not the person's act; open in the desktop app or a terminal, BR-28 still refuses and events wait.
- Start → the launch service, CLI mode, Selo Ops' checkout (two levels above the API's module) once the export lists it, request « Moniteur de bugs », auto mode; the name saved in the names store after the launch (as `git show 041ccd8^` had it); a failed start retried a minute later. Shortcut: a launch whose session id Claude Code does not name is not recorded and a minute later another starts, as the old worker; upgrade if seen.
- Reading a session → the monitor `curl`s Selo Ops' session and conversation routes on `apiUrl`, given in each prompt (`session` BR-27: no path handed over).
- Prompts → pure functions with their tests; the instructions in English, the events prompt opening with one French line; both restate the bug folder, the entry's keys `id` (`{YYYYMMDD-HHmmss}-{n}`), `status` (`open`, `launched`, `fixed`, `dismissed`), `project` (name, folder), `sessionId`, `title`, `description`, `evidence`, `fixPrompt`, `createdAt`, `updatedAt` (ISO 8601), and the rules of BR-05; the folder from config, `BUGS_DIR` overriding it for tests and the demo.

### Decided during build
- Shared queue code → `sessions.orchestrators.ts` exports `storeOf` (the serialized `app_settings` value), `batchOf` (header + oldest events within 20 000), `afterSent` and `eventSender` (resume readiness, person's stop, in-flight guard, retry a minute later); the orchestrator and the monitor both use them (orchestrator tests unchanged and green).
- Keys → switch `bugMonitor`, record `bugMonitorState` (`{ sessionId, events }`) in `app_settings`; `projects.projectIdOf` restored (removed with the worker) to find Selo Ops' project.
- Closed monitor → the sessions list reads the recorded id and lets `canReply` through a closed session for it alone; a session held by a live process outside the background still refuses.
- Start → not awaited by the tick, one at a time (one guard per app), the id recorded before the name is saved; a launch with no session id or no job id is not recorded and retried a minute later (unlisted until the export sees it, it would be forgotten as missing); the launch's request « Moniteur de bugs » makes its Remote Control name « selo-ops · Moniteur de bugs ».

## Stages
1. api — `feat(bug-monitor): api — the « Moniteur de bugs » session, its « Job done » events and its switch`
2. web — `feat(bug-monitor): web — « Moniteur de bugs » in « Réglages »`

## Tests
- api: started once when both switches are on and none recorded, named, never twice; switch off: no event, no stop, no archive, switched on again the same id; archived by the person or missing two reads: a new one, unsent events handed over; an event on « Job done » of another session only (not the monitor's, not the baseline, not switch off); queued across a restart, sent as one prompt oldest first under 20 000 once resumable, closed included; a person's stop holds them; a failed resume retried a minute later; the prompts hold the folder, the keys and `apiUrl`; orchestrator events unchanged; the settings route's switch.
- web: Vitest on the switch, disabled while « Lancer les sessions en CLI » is off, saved by « Enregistrer ».
- browser (demo): « Réglages › Lancement », the switch on and off with the CLI mode, saved; 1280 and 375 px.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

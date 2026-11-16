# Idle reply

Pages: `sessions-live` · Domain: `session` · Components: `api`, `web`

## Spec delta
- sessions-live + FR-71 — While « Lancer les sessions en CLI » is on (`settings` BR-05), « Ce qui est attendu » in the detail of a session Selo Ops can resume (`session` BR-28) ends with « Répondre »: « Oui, commit » while it is « Commit à valider », « Continue », and a text field « Ta réponse » with a count « 12 / 2000 », no more than 2000 characters typed, and « Envoyer » (also Ctrl+Entrée), disabled while the text is blank; a button sends its own label as the prompt, « Envoyer » the text typed; a session open in the desktop app or a terminal shows none, « Ouvrir dans Claude Code » (FR-20) staying its way to answer.
- sessions-live + FR-72 — While a reply is sent, every control of « Répondre » is disabled and « Envoyer » reads « Envoi… »; a reply sent clears the field with the toast « Réponse envoyée · la session reprend », and « Répondre » leaves the session until its new run shows, which reads « En cours »; a refused or failed reply keeps the text and shows its reason above « Envoyer » (a prompt blank, too long or starting with « - », the session changed meanwhile, Claude Code not found, a stop that did not end the session, a copy started under another id and left running as its own session, Claude Code's error).
- sessions-live ~ Non-goal: « Acting on a session: the page only copies commands, opens a session in the Claude app, starts a new one from the launch recap (FR-61) or from an « Action suivante » (FR-66), stops a CLI session (FR-64), archives, keeps a note and flags; it never sends a prompt to a session already started. » → « Acting on a session: the page only copies commands, opens a session in the Claude app, starts a new one from the launch recap (FR-61) or from an « Action suivante » (FR-66), stops a CLI session (FR-64), replies to a CLI session whose turn ended (FR-71), archives, keeps a note and flags; it never sends a prompt to a session that works or waits on a question or a permission, nor to one open in the desktop app or a terminal, which the Claude app or Remote Control answers. »
- session + BR-28 — Selo Ops resumes a session with the person's reply only on « Répondre » (`sessions-live` FR-71) while « Lancer les sessions en CLI » is on (`settings` BR-05), one reply at a time per session and one per run (a second one before the new run shows would stop the process the first one resumed), and only an open CLI session of the export (BR-25), not archived, whose current run is still the one the page showed and is « Commit à valider », « Tour terminé », « Job done » or « Arrêtée », and whose session no running process holds outside the background (the desktop app, a terminal).
- session + BR-29 — A reply stops the session's background process first when it still runs (BR-26) and goes on only once that process has ended, then resumes the session in its folder through Claude Code's resume of its id with the prompt alone, no other option, so that it continues under the same id, history and Remote Control session (an option, or a process still running, makes Claude Code start a copy under a new id, which the reply reports as a failure); the prompt is trimmed, 1 to 2000 characters, and never starts with « - », which Claude Code would read as an option.
- session ~ BR-01 — « … it acts on a session only to start a new one (BR-24) or to stop a CLI one (BR-26). … » → « … it acts on a session only to start a new one (BR-24), to stop a CLI one (BR-26) or to resume a CLI one with the person's reply (BR-28). … »
- session ~ BR-26 — « Selo Ops stops a CLI session on « Arrêter » or on « Archiver » (`sessions-live` FR-64, FR-65) through Claude Code's own stop … » → « Selo Ops stops a CLI session on « Arrêter » or on « Archiver » (`sessions-live` FR-64, FR-65), or before resuming it with a reply (BR-29), through Claude Code's own stop … »

## Business decisions
- Which sessions → an open CLI session of the export whose turn ended (« Commit à valider », « Tour terminé », « Job done ») or « Arrêtée » (a stopped or interrupted turn goes on with « Continue »); never one that works or waits on a question or a permission (roadmap work 3), archived, or outside selo
- Usual replies → « Oui, commit » (on « Commit à valider » only) and « Continue », each sending its label, one tap, no confirmation (phone first; a commit stays local, never pushed)
- Where → inside « Ce qui est attendu » of the detail only, not on the row nor the card (the detail is the phone's screen; FR-13's buttons stay as they are)
- Gate → shown and accepted only while « Lancer les sessions en CLI » is on (a resume starts Claude Code as a launch does; one switch guards every prompt Selo Ops sends)
- A session open elsewhere (desktop app, terminal) → no « Répondre », the Claude app or Remote Control answers it (a resume would run a copy beside it; the `Stop` hook, roadmap Q6, only if the need shows)

### Decided during build
- A second reply to the same run, before its new run shows → refused (`409 reply_in_progress`) and « Répondre » hidden meanwhile, in +BR-28 and +FR-72 (it would stop the process the first reply resumed, from another tab or device; the review's finding)

## Technical defaults
- Route → `POST /v1/sessions/{id}/reply` with the prompt and the run id the page showed: `409` when the run changed or the session can no longer be resumed (guards « Oui, commit » against a stale page); the session gets `canReply`
- Open elsewhere → checked at send time: a live status file of the session whose kind is not `bg` refuses, whatever origin `session_links` kept
- Stop landed → no status file with a live pid names the session, polled every 500 ms for 20 s at most after `claude stop` returns; past it `504`, no resume. Limit: roadmap Q4 saw a resume right after the stop still copy; this signal is not verified live, the first real reply checks it
- No live process (Claude Code ends an idle background one after about an hour; or Selo Ops stopped it) → no `claude stop`, straight to the resume
- Stop → the existing stop path (`claude stop {job}`, kept in `session_stops` on the run): a resume failing after it leaves the session « Arrêtée », ready for another reply; a new run clears it (BR-26)
- Resume → `claude --bg --resume {id} {prompt}`, argv only through `runClaude`, no shell, its folder the session's own (Claude Code finds a session by its folder), 30 s; a `resume` added to the existing `SessionLauncher` (Claude and demo), no new injectable
- Copy detection → the printed job's `state.json` read as the launch does: the same session id saves the new job id to `session_links` (a later « Arrêter » stops the right job); another id is a `502` `reply_copy`, nothing linked to the resumed session, the copy left running as its own session
- Prompt → validated by the schema: trimmed, 1 to 2000 characters, refused when it starts with `-` (no `--` separator: unverified whether Claude Code counts it as an option)
- One reply at a time → an in-memory set per session, as the stop's; a second send meanwhile is a `409`
- Demo → the demo launcher's `resume` answers the same id after a delay; `seedDemo` gets an open CLI session « Commit à valider » with a job id
- Delta beyond the request → `session` ~BR-26 (a reply also stops) and FR-72 (the feedback while sending)

### Decided during build
- The run id the page sends back → `runId` on `Session`, the current run's id (outside selo, its derived run key) (the page had no run id to send)
- `canReply` and the CLI mode → `canReply` leaves the switch out, the page adds it (`isCliLaunchOn`), the route checks it (the session list reads no setting)
- Eligibility at send time → the session as `GET /v1/sessions` derives it, checked once before the reply's own stop (that stop turns it « Arrêtée »); every refusal of the session itself (not CLI, closed, archived, a state not listed, a live non-`bg` process, outside selo) is one `409 not_resumable`
- Which job to stop → the live `bg` status file's job id, else the one kept; neither → `409 no_job_id`
- The job's `state.json` unread (no session id) → the reply succeeds, nothing linked (as a launch: the status file gives the new job id once seen)
- The stop's wait → counted in attempts (40 × 500 ms), not on the clock; `replyStopPoll` in `AppContext` shortens it in tests
- One reply per run → kept in the API's memory, lost on its restart (the window is the few seconds before the new run shows)
- One reply at a time on the page → « Répondre » waits while any reply is sent, whatever the session (one mutation for the page)
- The form → `ReplyForm`, a `<form>` whose « Envoyer » submits, as the projects' `AskForm`
- Demo → the seeded « Commit à valider » session « Garder le code promo » becomes a CLI one, its process gone (no stop in the demo), instead of a new session

## Stages
1. api — `feat(idle-reply): api — resume an idle CLI session with the person's reply`
2. web — `feat(idle-reply): web — « Répondre » in « Ce qui est attendu » of an idle CLI session`

## Tests
- api: launcher through `Spawn`: args exactly `--bg --resume {id} {prompt}`, the session's folder, a copy detected from `state.json`; service and route with the fake launcher and stopper: stop before the resume only while a live `bg` status file names the session, resume only once it is gone, stop timeout or failure → no resume, resume failing after a stop → stop kept, new job id saved; refusals: CLI mode off, not CLI, closed, archived, working, awaiting an answer, a live non-`bg` process, stale run id, blank, 2001 characters, leading `-`, a second send meanwhile
- web: Vitest on the replies offered per state (« Oui, commit » on « Commit à valider » only, « Continue » on every resumable state)
- browser: demo, CLI mode on: the seeded « Commit à valider » session's detail → « Oui, commit » → toast; free text with its count and Ctrl+Entrée; CLI mode off: no « Répondre »; a desktop-app session: none; at 1280, 640 and 360 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [ ] Spec merged

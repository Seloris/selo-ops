---
description: "api — orchestrators, dev agents, sheet holds, the agents' switches. Use when changing the files it covers."
paths:
  - "api/src/features/sessions/sessions.{agents,devagents,orchestrators,sheets}.ts"
  - "api/test/sessions/sessions.{agents*,devagents*,orchestrators*,parents*,sheets}.test.ts"
---

# api — orchestrators, dev agents, sheet holds

All of it runs on the push watch's tick (`push.md`), its sends not awaited; its state is in `app_settings`, each store changed one write at a time.

- **Events** (`orchestratorEvents`, `session` BR-41, BR-42): a child's states, sent as one reply's resume.
  - Never queued: an event asking nothing (`isWakeEvent`), an end already given for that run (`orchestratorEventsDelivered`).
  - A child's wait on the person wakes no dev agent (`wakingOf`): kept for the next event that does, dropped once the child moved on (`withoutPastWaits`), and it holds neither the rotation nor the new address.
  - A `work` the person handed skips the debounce.
  - No event asks it to land (`dev-agent` BR-03): a stored `land` or `train` event is dropped unsent. A landing session under it sends its states as any child's.
- **Chained works** (`orchestratorChains`, `session` BR-71): given back with their child's end.
- **A project's dev agent** (`dev-agent` BR-01 to BR-05, `devAgents`: project id → session id and `predecessors`): the recorded one, else one started; its events kept while closed; its prompts end with `DEV_AGENT_EVENTS_REMINDER` (`DEV_AGENT_REMINDER` on a resume). After a `/clear` its record, events and chains move to the successor (`successorMover`, `presenceOf`); forgotten only when archived, or missing two reads in a row (a locked file is not a gone session).
- **Rotation** (`dev-agent` BR-15): past `rotationTokensOf` and idle for `ROTATION_IDLE_MS`, through the agents' reset.
  - A fresh dev agent already holds 60k to 85k of context (Claude Code's own prompt and tools): a threshold is judged on what it leaves above that.
  - Only an `autoCompactWindow` lowers the 300k: the 200k `session` BR-52 deduces for a model with no `[1m]` is no known window (`claude-opus-5-6` sessions reached 298k uncompacted, 2026-12).
  - Checked again in `rotateOnce` once replies are held (`rotatingIds`): the tick's list may be older than a reply just sent.
  - Its open children, held works and the end of the person's exchange (`devExchangeOf`; its questions and where its last turn ended from `ConversationReader.marks`) go in the successor's first request (`devAgentOpeningOf`, cut to what `FIRST_PROMPT_MAX` leaves), which has it take up what was left undone, else read nothing.
  - `whileReplaced` holds the messages during any reset, once what is on its way went and showed (`settled`, else `409 reply_in_progress`); `movedTo` (in memory) sends the last successor those of a page still on the archived one, refused once that successor is archived or gone.
- **Switches** (`disabledAgents`, `dev-agent` BR-06, `bug-monitor` BR-12): off stops the session, on resumes it (`AGENT_RESUME_TITLE`) or starts one. A reset starts the new dev agent before it archives the old one, so a failed start loses nothing; the bug monitor's archives first.
- **Hand-off** (`handOff`, `POST …/dev-agent/work`, `dev-agent` BR-10): `409 no_dev_agent`; `409 already_queued` for a bug whose event waits unsent, checked and added in one change of the store. From another project (`originProjectId`, BR-14): `422 handoff_same_project`, `409 agent_disabled`, the target's dev agent started when it has none; the child is then recorded on the origin's ticket with its own project as `workProjectId` (`ticket` BR-19).
- **Sheet holds** (`touches`, `session` BR-78): `{sheet}`, `{sheet}#{zone}` or `{sheet}#{FR-nn|BR-nn}`, a part read in the base checkout's sheet (`400 sheet_part_unknown`).
  - A session in `sessionTouches` holds its sheets while open, until its work is registered, and again in a later run than the one that registered it while that run works or waits on the person (`registered`, `holdsSheets`).
  - A held launch answers `202` with `queuedAfter`, its arguments kept in `orchestratorChains` in place of the same ticket's (`409 sheet_held` with no orchestrator).
  - Free (`isFree`), Selo Ops starts it itself (`startFree`: oldest first, one at a time, not awaited). The quota, the CLI mode, a dev agent off or « En pause » or the checkout under test keep it held; a refused start gives it back in the holder's event with `refusal`. A start that may have made its session (`launch_timeout`, or `startingAt` found again after a restart) goes back with `isMaybeStarted`, never made twice.

# Bug monitor clear

Pages: none · Domain: `bug-monitor` · Components: `api`

## Spec delta
- bug-monitor + BR-10 — A `/clear` in the monitor makes Claude Code go on in the same background job under a new session id, whose export holds no run before its first prompt; on each read Selo Ops takes the recorded monitor's job's current session from Claude Code's state of that job, and once it differs from the recorded monitor, records that successor as the monitor (BR-11), so that the monitor keeps its name, its pin, its bug count and its events whatever the person clears; a compaction keeps the session's id, and the monitor with it.
- bug-monitor + BR-11 — On a successor (BR-10), Selo Ops moves to it the predecessor's name (`session` BR-37) and the parent link of the predecessor's children (`session` BR-38), keeps the events not sent yet for it (BR-04) and sends them to it as soon as it can be resumed, before its first run shows too; the predecessor stays a plain closed session, neither archived nor ever an event (BR-03).
- bug-monitor ~ BR-02 — « … Selo Ops forgets it, and starts a new one, only once the person archived it or once it is missing from the export two reads in a row. » → « … Selo Ops forgets it, and starts a new one, only once the person archived it or once it is missing from the export two reads in a row with no successor (BR-10). »
- bug-monitor ~ BR-03 — « An event is a session of any project, other than the monitor, whose state enters « Job done » … » → « An event is a session of any project, other than the monitor and the sessions it went on from (BR-10), whose state enters « Job done » … »

## Business decisions
- What becomes of the session before the `/clear`? → A plain closed session, unnamed, unpinned, its conversation still readable; never archived (BR-01: Selo Ops archives nothing of the monitor on its own).
- Its name? → Moved, as it is, to the successor (a name the person gave stays theirs; two rows named « bug-monitor » would mislead).
- The fix sessions it started? → Moved under the successor, so that the monitor's tree stays whole at the top and `session` BR-44 reads its working children.
- When does the successor show in Sessions live? → From its first run, as any session: Selo Ops' next events prompt or the person's next message gives it one; the export lists no session before.
- Orchestrators lose their role on a `/clear` the same way? → Out of this work: a blueprint of its own if wanted (open point).

### Decided during build
- A `/clear` while « Moniteur de bugs » or the CLI mode is off? → The successor is followed all the same, on every read (BR-10 holds whatever the switches), so that the monitor switched on again is still the same one (BR-02).

## Technical defaults
- Successor link → Claude Code's job state file (`{jobs dir}/{job id}/state.json`, already read by the launcher): `resumeSessionId` is the job's current conversation, `sessionId` the one it started with; seen on the real monitor (job `ee89524c`: `resumeSessionId` `270e7e33…`, whose transcript opens on the `/clear`); no change to the selo-feed plugin.
- Job id → the recorded monitor's stored link (`session_links`, written at its launch); the successor's link gets the same job id, so that its stop and screen work.
- Order → the successor check runs before the missing-reads count of the tick, so that the predecessor, ended or gone, never starts a duplicate.
- Predecessors → their ids kept in the monitor's recorded state, for BR-03; a chain of clears while Selo Ops was off is followed in one step (the job names only its latest session).
- Reply path → takes the recorded monitor with an export file and no run yet (no run id to compare, its process stopped first as BR-29 says), so that events reach a successor nobody prompted yet.
- `/compact` → nothing to do: compaction adds a `compact_boundary` to the same transcript under the same id.

### Decided during build
- Where the job state is read → a `currentSessionOf(jobId)` of the session launcher, beside the launch's own read of `state.json`: `resumeSessionId`, else `sessionId`, each UUID-checked, a malformed one ignored, nothing else of the file kept (it holds `providerEnv`); the fake and demo launchers answer none (the demo never clears).
- A job naming a session already among the predecessors → ignored, so that a stale state file never moves the monitor back.
- The moves → name (kept as it is, its date too), children's parent links, the successor's link (`cli`, same job id), then the monitor's state last; each write safe to run again, so a failure mid-way is retried whole on the next tick instead of one transaction across tables.
- A successor with no run yet → counted as present (its export file, `runlessRootOf`), never as missing, and sent its events as a recipient with the run id `no-run-yet`, which the reply path takes for the recorded monitor alone (its live process stopped first, BR-29); a second batch before its first run shows waits for the one-minute retry (`reply_in_progress`).
- A successor the job names before its export file exists → never counted missing for a minute after it was followed, then as any monitor (review finding: the two writes' order is not known).
- Predecessors → kept when a new monitor replaces a forgotten one (BR-02): they are past monitor sessions, still no events.

## Stages
1. api — `fix(bug-monitor-clear): api — the session after a /clear of the bug monitor stays the bug monitor`

## Tests
- api: a job whose current session differs records the successor, moves the name and the children's parent links, keeps the queued events, starts no new monitor even with the predecessor ended or missing two reads; the predecessor entering « Job done » queues no event; the same id (no clear, a compaction) or an unreadable job state changes nothing; events reach a successor with no run yet through the reply path.
- browser: none (no front change: the flag `isBugMonitor` already drives the pin, the colour and the bug count; a `/clear` cannot be staged in the demo).

## Progress
- [x] Stage 1 — api
- [x] Review
- [x] Spec merged

---
description: "api — Claude Code's CLI: launch, stop, reply, queue. Use when changing the files it covers."
paths:
  - "api/src/shared/claude.ts"
  - "api/src/features/launches/**"
  - "api/src/features/sessions/sessions.{queue,service,stopper}.ts"
  - "api/src/seed/demo.launcher.ts"
  - "api/test/launches/**"
  - "api/test/sessions/sessions.{cli*,queue*,reply*,stopper}.test.ts"
  - "api/test/sessions/sessions.launch.routes.test.ts"
---

# api — Claude Code's CLI: launch, stop, reply, queue

Tests and the demo: a fake launcher and stopper, temporary folders; never `claude`, never the person's files. Every run goes through `src/shared/claude.ts` (`CLAUDE_BIN`, no shell, 30 s at most).

- **Launch** (`session` BR-24, `launchArgsOf`), only while « Lancer les sessions en CLI » is on, in a checkout the export lists:
  - `bgIsolation: "none"`, else Claude Code moves the session to a worktree of its own. Never `--session-id`: `--bg` ignores it and picks the id itself. `--disallowedTools={tools}` in one argument, else it takes the prompt as one more tool.
  - The job id is on stdout's `backgrounded · {jobId}` line (hints follow it), checked by `jobIdOf` before it reaches a path; the session id in `jobs/{jobId}/state.json`. That file also holds the session's environment (`providerEnv`): only its session ids are read, the rest never kept, logged nor served. Its `resumeSessionId` is where the job goes on after a `/clear`.
  - `SELO_OPS_URL` (the API's address, for the plugin's proxy) goes to every launch and resume, never `PORT`.
- **Stop** (`session` BR-26): `claude stop {jobId}`, never a kill (the supervisor restarts a process that dies); kept in `session_stops`, tied to the run.
- **Reply** (`session` BR-28, BR-29, BR-54), in the session's own folder (`resumeFolderOf`: the transcript's, when kept under a subfolder's name):
  1. `409 held_elsewhere` while a live status file outside the background names the session, read again at send.
  2. A live `bg` one: `claude stop` first, then its status files and processes polled every 100 ms (20 s at most) until gone, and 500 ms more: the status file goes before its process, and the daemon holds the session a moment after it. A resume sent meanwhile starts a copy.
  3. `claude --bg --resume {sessionId} {prompt}`, no other option: one makes Claude Code start a copy under a new id (`502 reply_copy`). The model and effort of the launch are kept by Claude Code itself (`respawnFlags` of `state.json`, checked on 2.1.355, `session` BR-50).
  4. A resume that went removes the reply stops (`isBeforeReply`) and a turn's cut, never a person's stop.
- **Cut of a turn** (`…/turn/stop`, `session` BR-102): answered once the process ended (`504 stop_not_landed` past 20 s); kept with `reason: "turn"`, it holds the queue and the events as a person's stop does, until the next resume.
- **Queue** (`session` BR-59, `sessions.queue.ts`, `app_settings`' `queuedReplies`): sent on the watch's tick, not awaited, joined in order, once `replyBlock` is null and no stop of the person holds the run; dropped when archived. `…/queue/send` sends at once (`isInterrupt`), `409 queue_sending` while one is in flight; its optional message is never stored unless the reply cannot hold it.
- `landing` comes from the land service alone (`landings.md`): the public route refuses it (`publicLaunchSessionSchema`). `touches`: `dev-agents.md`.

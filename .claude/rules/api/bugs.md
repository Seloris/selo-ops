---
description: "api — the bug monitor and the bugs. Use when changing the files it covers."
paths:
  - "api/src/features/bugs/**"
  - "api/src/features/sessions/sessions.bugmonitor.ts"
  - "api/src/seed/demo.bugs.ts"
  - "api/test/bugs/**"
  - "api/test/sessions/sessions.bugmonitor*.test.ts"
---

# api — the bug monitor and the bugs

- **The monitor** (`bug-monitor` BR-01 to BR-04): one session in this checkout, started by `wake`, one start at a time, concurrent callers awaiting it, only while its row's switch, `cliLaunch` and the listening (`app_settings`' `bugMonitor`) are all on. Listening off: `wake` refuses `409 bug_monitor_not_listening`, « Activer » saves the switch and leaves it stopped, the reset only archives and forgets.
- Its state is `bugMonitorState` (its id, « Job done » events unsent, predecessors); events are queued only while listening and sent through the orchestrators' queue helpers, resumed closed too. It takes no request (BR-07): a fix request stored before is dropped unsent.
- After a `/clear` (BR-10, BR-11) the tick records the session its job goes on in (`currentSessionOf`, on the job id of `session_links`), its name, children and link moved; the reply path takes that successor before its first run (`runlessRootOf`, run id `no-run-yet`).
- **The list** is `BUGS_DIR`, else `.claude/local/bugs` of this checkout, read on each request: a bad file is skipped, logged once and named in `skippedFiles`, a missing folder is empty, an unreadable one `503 bugs_unreadable`. No route sets a bug's status, deletes it or opens the folder.
- **A fix launch** (`bugId`, BR-17): a strict id found in the folder's listing, never a raw path; the bug open (`409 bug_not_open`) and the project its own (`fixProjectId`, else Selo Ops' own: the export's project whose root is this checkout; `422 bug_fix_elsewhere`); never under the monitor. Then « lancé »: only `status` and `updatedAt` rewritten, its other keys kept, temporary file then renamed; the session in `bugFixSessions` (BR-09).
- `folderOpener` (`bugs.opener.ts`): the folder alone, detached, no shell; only a failed start is an error, since Explorer exits 1 on success.
- The demo's monitor is recorded, never started, its opener opens nothing. Tests: `ctx.bugs`.

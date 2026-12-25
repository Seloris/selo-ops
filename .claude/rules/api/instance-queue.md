---
description: "api — the queue of a project's one instance of its app. Use when changing the files it covers."
paths:
  - "api/src/features/projects/projects.instance.ts"
  - "api/src/features/sessions/sessions.instance.ts"
  - "api/src/features/sessions/sessions.loan.ts"
  - "api/src/seed/demo.instance.ts"
  - "api/test/sessions/sessions.{instance,loan}*.ts"
  - "api/test/projects/projects.testqueue.instance.routes.test.ts"
  - "api/test/servers/servers.instance.routes.test.ts"
  - "api/test/seed/demo.instance.test.ts"
---

# api — the one instance of an app and its queue

`server` BR-12 to BR-16, `session` BR-118: a project with `fixed_ports: true`.

- **The record is the plugin's** (`selo/instance.json`, its docs/runs.md): read by `createInstanceReader`, changed only by its `instance.mjs`, run by `createInstanceTool` without `CLAUDE_CODE_SESSION_ID` and with `SELO_OPS_URL`, this API's own address. The reader works out the holder without a process; a program outside selo, which only the ports tell, comes from `status` on the tick (`foreignIn`, in memory).
- **A session that waits** has its turn ended and a place: `instanceWait`, its `state` then `awaiting-answer` when it is first behind a branch under test, an app or a program outside selo, else `working`. Whoever reads a `Session`'s state needs nothing more; what reads the export itself asks `instanceWaits.stateOf(id)`; events are neither raised by it nor sent to it.
- **The turns** (`createInstanceTurns().tick`, every 5 s from `server.ts`, the base checkout's API alone, `isBaseCheckout`): frees what a session that is gone, stopped, over its limit or done still holds, then gives the first place whose session can start (`give`) and resumes it through the reply queue (`replyQueue.resume`). `instanceTurns` in the settings holds the last turn sent, written before it goes: never sent twice. A failed resume, or none shown within 2 minutes, passes the turn on (`pass`). A session dead before the export saw it again is freed 2 minutes after it took the turn, once no live process has it (`isLive`, Claude Code's status files); a command its ended turn left running in the background (`backgroundTasks`) keeps the turn while that process lives.
- **« Tu peux prendre la main »** (`sessions.loan.ts`, `POST /v1/sessions/{id}/instance`): `requireOrigin`, in no agent tool. The plugin's `lend` stops the app; programs « Lancé ailleurs » are read by `servers.programsOn`, refused `instance_confirmation` with their pids, then `pid_changed` or `port_held`. The tick sends the turn's message.
- **Given back** by the tick (`giveBack`, not awaited): `servers.startLent` starts `loan.servers` again, then `returned` whatever happened, the queue blocked until then; a failure is kept in the settings (`instanceRestartFailures`) for « File de test ».
- **« File de test »** reads `branchInstanceOf`: a branch waiting or lent is not validated (`instance_waited`, `instance_lent`), its pass due (`isPassDue`) and counted by the test queue's tick once it has the instance.
- **« Serveurs »** (`servers.service.ts`): `instanceTurn` refuses every start of the project (`instance_in_test`), a branch under test with its app stopped reads as `heldBy`; the keeper skips a checkout kept out, no failure counted. Ports forced fixed in Selo Ops alone have no queue.
- The demo's `instance-*` projects run the plugin's own `instance.mjs` but for `lend`, faked (`demo.instance.ts`): their slot files bear the demo's own pid, which the plugin would kill.
- Any reply but Selo Ops' own resume leaves the session's place (`leave`, in `sessions.reply`).
- `GET /v1/instance-queue` is asked by the plugin: its answer's shape is a contract.
- Tests: the plugin's own script on a temporary repository, the record written by hand, `SELO_CLAUDE_HOME` a temporary folder; the pids of a slot file are the test's own, a component's pid one it started, its `startedAt` the real time: the plugin kills no pid whose process started after its record.

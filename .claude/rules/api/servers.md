---
description: "api — the servers. Use when changing the files it covers."
paths:
  - "api/src/features/servers/**"
  - "api/src/features/projects/projects.slots.ts"
  - "api/test/servers/**"
  - "api/src/seed/demo.servers.ts"
---

# api — the servers

`server` BR-01 to BR-11.

- **What it reads:** each checkout's manifest by the installed selo-flow's own `scripts/manifest.mjs` (`servers.runner.ts`, found in `installed_plugins.json` as the project's `selo-run.mjs` does), and the plugin's run records (`{git common dir}/selo/slots/*.json`, `services/*.json`, `projects.slots.ts`). Their contract is the plugin's docs/runs.md: any field may be absent; `readyAt` absent reads as running, `null` as starting; a dead record's components as stopped.
- **A start** takes a checkout the project lists and names its manifest gives, never a path nor a command of the request. It runs `run.mjs` detached through a process that exits at once (`SELO_STARTED_BY=selo-ops`, Selo Ops' own env keys removed by `runEnv`), its output in a temporary file until the `SELO_RUN` line (65 s at most); `422 plugin_too_old` below 3.13.0. Refused first: `409 fixed_ports_held`, `fixed_ports_slot`, `port_held`.
- A restart waits for the stopped server's port to be free before its start.
- **« Lancé ailleurs » and a take-over** (`servers.system.ts`): a manifest port answering with no live record, its process found inside the checkout by its path or command line (the deepest checkout). `taskkill /T` only on `isConfirmed` with the pid confirmed per name, every row checked before any kill, its listener read again right before it (`409 pid_changed` when it differs, left the checkout or is Selo Ops' own).
- **The processes a list shows may be 30 s old** (`processKeptMs`: PowerShell costs 0.6 to 0.9 s a poll), dropped when the answering ports change; an action never uses them, it looks again (`processesOn`, `isFresh`). `processKeptMs` and `sharedReadsMs` are 0 in the tests, unless given.
- The keeper (`tick()`, every 2 s) runs from `server.ts` only, never `createApp` nor the demo. A log is the record's own, never a path of the request.
- **A project with one instance of its app** (`instanceTurn`, `heldBy` with no component, `startLent`, the keeper held back): `.claude/rules/api/instance-queue.md`.
- Tests: `ctx.servers` (fake runner and machine), a stub plugin in a temporary folder for the real runner; the demo's are fake too: never a real server, process or port.

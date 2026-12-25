---
name: run
description: "Start or stop the app (its components, a service, or its demo) on this worktree's slot and give its URLs. Use when the person asks to start, launch, run, open or stop the app, a server or its demo, or asks on which URL it runs."
argument-hint: "[component | service | all] [demo | stop] [--worktree {name}]"
---

# Run the app

Read `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` and `rules-run.md` first, plus `rules-worktree.md` with ` --worktree`. Arguments: component or service names or `all` (default `all`), then `demo` or `stop` (also read as `--demo`, `--stop`), then ` --worktree {name}` (`rules-worktree.md`, **Choosing the checkout**; the run then takes that worktree's slot).

1. **Start.** From the project's root, `node ${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs {components} [--demo]` as a background command (the session's background-command tool, never a blocking call), keeping its output. Wait for its `SELO_RUN {json}` line, for up to about 2 minutes, with the session's wait or monitor tool.
2. **Report.** The slot (and the worktree's name when the session is in one), the mode (dev or demo) and one link per component, the front first, the ones found running marked so, then the services with their port. A line before `SELO_RUN` that says `no demo for …` says the run fell back to the dev servers: repeat it.
3. **Stop**, with `stop`: `node ${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs --stop [{components}] [--demo]` (a short foreground command), then say what it stopped; exit code 1: what `could not be stopped` still runs, name it with its pid. A run another session started on this worktree is stopped too: say so. A service stops only when the person names it: say that other worktrees may use it.

**Errors.** The run exits with its message, which you repeat with what to do:

- `has no port` (or `demo_port`): the component's block lacks it, `/selo-flow:setup component {name}` adds it.
- `Port … is taken`: a process this run did not start holds a port of the slot (a server started by hand): name the port, stop that process or run `/selo-flow:run stop` first.
- Exit code 3: the slot's demo serves another session (a `try` running); start it again in a few minutes. Or, with `The fixed ports are held by the run of {folder}`, another checkout runs: name it, the person stops it there. Or, with `The only instance of the app is taken by …`, a branch under test or a browser test has it: say who, never take its place (`rules-run.md`, **The one instance**).
- A component or a service that exits or does not answer: its last output lines (a service's are in the log the message names), and the likely cause when they show it.

**What runs, why it stopped:** `node ${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs --status` (the slots and services, who started each, the exit codes, who stopped it), then the `log` of the entry.

Outside a session the person runs the same script with `node selo-run.mjs [component | all] [--demo]` at the project's root (Ctrl+C stops it), or the shortcut its stack pack gives (`npm run app` with `react-express`).

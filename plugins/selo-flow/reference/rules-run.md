# Rules: running the app, the browser test

Read with `rules.md` when the app is started (`run`, `try`, a lane's browser test, iterate) or a browser test runs.

## Running the app

One script starts a project's components: `node ${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs [component … | all] [--demo]`, from the root, behind `/selo-flow:run`, `try` and the project's `selo-run.mjs` (`node selo-run.mjs`, outside a session; a detached project's, `node {home}/selo-run.mjs`, from the root, `{home}` the manifest's). Never start a component's server another way when it has a `serve` or a `demo` command.

- **Slots.** Each run takes a slot, so several worktrees run their copy side by side: on slot n every port is the base port + 10 × n (slot 0 = the base ports). The slot is chosen when the run starts: this root's live run is reused, else the slot this root had last when it is free, else the lowest free one; a slot is free when no live run holds it and its ports are free. Recorded in `{git-common-dir}/selo/slots/{n}.json`, one file per slot, shared by every worktree of the repository: the file whose `root` is a worktree gives that worktree's last slot, named with it (`rules-worktree.md`, **Choosing the checkout**); a worktree that never ran, or whose last slot another root took since, has none. With `fixed_ports: true` in `selo.yaml`, always slot 0: while another checkout runs there, the script names its folder and exits with code 3.
- **The registry.** Each component's entry says who started it (a session, Selo Ops, a terminal), when, when it answered, its supervisor and its log (`{git-common-dir}/selo/logs/`); one that ended leaves its exit code in `exited`, with who stopped it when the stop was asked for. `run.mjs --status` prints the slots and the services as JSON, each with `live`. The files are a contract with Selo Ops, which writes them too: `docs/runs.md`, fields added only.
- **What it starts.** The components named (all by default) and those they `need`, in `stages` order, each awaited on its url: their `demo` with `--demo` when every one of them has one, else their `serve`. Each command gets `PORT`, `SELO_SLOT` and the `{NAME}_URL` of each component it needs. It stays in the foreground (a background command in a session) and prints one `SELO_RUN {json}` line once everything answers: the slot, the mode, each component's url and whether this call `started` it or found it running, and the `services` the same way.
- **Services** (`selo.yaml`): the processes the components need that are not components, one per repository on a fixed port. Started first when they do not answer, detached: they outlive the run. `--stop` never touches them; `--stop {service}` stops one selo started, only when the person asks: other worktrees use it.
- **Stop.** `run.mjs --stop [component …] [--demo]` stops this root's run, or those components of it (named ones in one mode: dev, or demo with `--demo`); exit code 1 when one could not be stopped, which it names: it still runs. Nobody stops what it did not start, except by an explicit `--stop` the person asked for: a component found running belongs to someone else.
- **Demo.** A slot's demo serves one session at a time: `--demo` exits with code 3 while another live run holds it; with `--wait {s}` the script retries for up to s seconds first (`try` passes `--wait 600`), never a polling loop in the session.

## The browser test

A lane's browser test runs on the front's demo when it has `commands.demo`, else on its dev server (`commands.serve`, or the "Local run" of its `CLAUDE.md`): it is never skipped for want of a demo. Only the person skips it: ` --no-browser`.

**It is proportionate** to what the work changed in a front:

- **none** when the work changed no file of a front component (an api alone, a spec, a script): said `not run (no front change)`;
- **one scenario and one screenshot** for a small UI change: one view, about 50 lines of front code or less;
- **the scenarios the change needs** otherwise (a blueprint's `browser:` line).

**It runs in a fresh subagent**, never in the implementer's context: `general-purpose` on `models.implementer` and `efforts.implementer`, its description ending `try` (`tester · web try`, so Selo Ops marks the step), its prompt: run `/selo-flow:try` on these scenarios, the worktree, the mockup to compare with when there is one, at most 3 screenshots, and return only the gaps found (one line each: the scenario, what was expected, what was seen; `no gap` when none), never an image. The implementer fixes from that list. Under an autonomous `pilot`, a step's subagent has no Agent tool: it stops before its browser test, and `pilot` spawns the `… try` subagent itself, with the review in one message, before the step's fix pass (`rules-orchestrator.md`). A session without the Agent tool and no orchestrator runs the `try` skill itself (a Skill call, which Selo Ops also marks), with the same 3-screenshot cap, and keeps no screenshot in its report.

At most two rounds of fixes after the first run: what still fails then is reported with the lane's result (open in autonomous mode), never a third round. A review's fix pass runs it again only when its fixes changed a front, on the scenarios they touch.

**In the browser:** always open a new tab on the app's URL before any action; never act on, nor retry on, a browser-internal tab (`chrome://`, a new-tab page, an extension page): open a fresh tab on the URL instead.

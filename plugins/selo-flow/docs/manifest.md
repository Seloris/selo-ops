# The manifest

selo knows nothing about a project's stack. Everything it needs is declared in two places, inside the project, both read by the plugin's `scripts/manifest.mjs` (the single parser used by the skills):

1. the project's **`selo.yaml`**, at its root beside `CLAUDE.md`, which describes the application: name, base branch, languages, components in implementation order;
2. one **`CLAUDE.md` per component**, which holds a fenced `component` block describing that component. Claude Code loads a subfolder's `CLAUDE.md` when it works on files under it, so a component is autonomous: it can move to its own repository and keep its instructions.

Both are YAML (a small subset: maps, lists, scalars, inline `[a, b]` and `{a: b}`, `#` comments). The rest of each `CLAUDE.md` is free Markdown: conventions, glossary, hard rules.

The parser walks up from the folder it is given to the nearest `selo.yaml`, so a component's folder finds the project's manifest; it never walks past a `.git` folder, so a nested repository never inherits the manifest around it.

**A detached project** (`reference/rules-detached.md`) keeps both under its selo home in `.selo/`, the clone of a companion repository nested in the checkout: its project's folder of a shared companion, `.selo/{folder}/selo.yaml` and `.selo/{folder}/components/{name}.md` for each component's block, or, for a companion of its own made before, `.selo/selo.yaml` and `.selo/components/{name}.md` (the team's own `CLAUDE.md` files are never read). The parser stops on a folder holding `selo.yaml`, `.selo/selo.yaml` or one `.selo/{folder}/selo.yaml` (from inside `.selo/`, the checkout around it); a root's own `selo.yaml` wins, then `.selo/selo.yaml`; two folders of `.selo/` holding one are an error naming them. Last, a **home in the vault** (`project` BR-37): the project's git folder records `{vault, folder}` in `{git-common-dir}/selo/home.json` (`landing.mjs home`), and the home is `{vault}/Artefacts/{folder}` from the base checkout, `{worktree}/.selo/Artefacts/{folder}` from a worktree (its `.selo/` a worktree of the vault), when it holds `selo.yaml`. The resolved manifest gives `root` (the checkout: components' paths, commands, runs), `home` (the root, `.selo/` or `.selo/{folder}/`), `detached`, `companion` (the clone's top, where its git runs), `folder` (null for a companion of its own; `Artefacts/{folder}` in the vault) and `companionBranch` (`{folder}/{baseBranch}`, or `{baseBranch}`; the vault's checked-out branch, null on a detached HEAD), and `vault` (the vault's path, null elsewhere), the last four null attached; a component's `file` is its instructions' path from the root. `findHome(dir)` and `seloHome(root)` give the home to a script, `companionOf(root, home, baseBranch)` the companion, `companionBranchOf(manifest, branch)` a worktree's companion branch (`{folder}/{branch}` in the vault), `vaultOf(root)` and `homeRecord(top)` the vault's record.

## `selo.yaml`

```yaml
selo: 2.0.0                    # the plugin version that wrote or last updated the project (setup, setup update)
name: my-app
base_branch: main              # the branch every session commits on
language:
  chat: fr                     # what agents speak to the user
  repo: en                     # everything written to the repository
fixed_ports: true              # the commands ignore PORT: always slot 0, one checkout at a time (optional)
changelog: fragments           # file (default) | fragments | fragments-keep: where a worktree writes its changelog entry (optional)
planning: project              # home (default) | project: a detached project's .planning/ in its selo home or at its root (optional)
services:                      # processes the project needs that are not components (optional)
  - name: store
    port: 10000                # fixed, never shifted by the slot
    start: npx my-store --dir .store
    path: src                  # where it runs (optional, the root by default)
components:                    # the order is the order of the stages; paths relative to this file
  - name: api
    path: src/api
    handoff: src/api/openapi.json     # file the stage leaves for the next ones (optional)
  - name: web
    path: src/web
    needs: [api]                      # stages that must be committed first, and services (optional)
    port: 4200                        # the dev server's port: a front with a port is browser-tested (optional)
    demo_port: 5181                   # where its demo answers (optional; also allowed in the component block)
```

A key the parser does not know (at the top level, in a component, a service, its `commands` or `language`) is ignored and reported in the resolved manifest's `warnings`, as is a `demo` command without its `demo_port`; a skill tells the person.

### Services

A service is an emulator, a queue, a local database: what the components need to run, and is not built. One instance per repository, shared by every slot, on its fixed port, with no `PORT` given to it. A component names it in its `needs`; the resolved manifest splits them: the component's `needs` keeps the components, its `services` the services, so a service is never a stage. The name (letters, digits, `-`, `_`, `.`) differs from every component's. Top level: `services`, each `name`, `port`, `start`, `path`. `start` stays in the foreground (`docker compose up`, never `-d`): a command that returns reads as a service that exited, and selo can no longer stop it.

A run starts the services its components need, dev or demo, before them; `run.mjs {service}` starts one alone. The service runs in the project of the main checkout when its `path` exists there (the same data for every worktree, and a worktree can be removed while it lives), else in this one. It outlives the run; only `run.mjs --stop {service}` stops it, and only when selo or Selo Ops started it: one that already answered on its port is reused and left alone. A service has no demo.

### Fixed ports

`fixed_ports: true` is for a project whose commands ignore `PORT`. The resolved manifest has `fixedPorts: true`, `slot: 0` and unshifted urls in every checkout, whatever `--slot` says. Any checkout may run, one at a time: while another one holds slot 0, `run.mjs` names its folder and exits with code 3. A browser test takes its turn on that one instance, or a place in its queue; a branch under test in the main checkout holds it, its app running or not (`scripts/instance.mjs`, `docs/runs.md`).

### Changelog

`changelog:` says where a worktree's work writes its changelog entry (`reference/rules-changelog.md`, **The changelog**); the resolved manifest has `changelog`, `file` when the key is absent. Any other value is an error.

- `file`: the work's last commit writes `.planning/changelog.md`; two worktrees that land the same day may conflict on it at their sync.
- `fragments`: in a worktree, the work writes its entry to `.planning/changelog.d/{worktree}.md`, committed on its branch (entry lines only, `- {kind} — {text}`, blank lines allowed); `landing.mjs land --yes` folds it into `changelog.md` under today's heading, inside that worktree's own squash commit, and deletes it. On the base branch, the entry goes to `changelog.md` as with `file`.
- `fragments-keep`: the same fragments, never folded by the landing: they stay on the base branch for the project's own release script (one that folds them under a version heading).

### Planning

`planning:` says where a detached project's `.planning/` lies (`project` BR-41; `reference/rules-detached.md`): `home`, the default, under its selo home with selo's other files; `project`, at the checkout's root, tracked in the project's repository and carried by its branches, its commits holding the specs, blueprints and changelog entry with their `Spec:` line. The resolved manifest has `planning`, the folder holding `.planning/` (the home, or the root); `findPlanning(dir)` gives it to a script. Another value, or `project` on an attached project, is a warning, ignored. `/selo-flow:setup detached --planning project` writes it.

### Models

Not in `selo.yaml`: the models are the person's setting, not the project's (two people on one repository pick their own), read from the environment, the `env` block of `~/.claude/settings.json` (a new session after a change). The resolved manifest's `models` holds them, so a skill reads them there. One model per role, any model Claude Code accepts as a subagent's `model:` (`opus`, `sonnet`, `haiku`, `fable`). Roles: `planner` (spec, plan), `implementer` (code), `reviewer`, `runner` (mechanical work), `explorer` (code searches), and `tester` (the browser test), which is in no preset: it runs on the implementer's model, unless `SELO_MODEL_TESTER` names its own. Two presets: `standard`, the default, and `lean`, sonnet as implementer for the person who wants it (a more detailed blueprint under `pilot --questions none` only):

| Role | `standard` | `lean` |
|---|---|---|
| planner | opus | opus |
| implementer | opus | sonnet |
| reviewer | opus | opus |
| runner | haiku | haiku |
| explorer | haiku | haiku |

`SELO_MODELS` picks the preset (absent: `standard`); `SELO_MODEL_{ROLE}` overrides one role, the others keep the preset:

```json
{
  "env": {
    "SELO_MODELS": "standard",
    "SELO_MODEL_PLANNER": "fable",
    "SELO_MODEL_REVIEWER": "fable"
  }
}
```

An unknown preset reads as `standard` and is reported in the resolved manifest's `warnings`. A `models` key left in `selo.yaml` (before 2.8.0) is an unknown key: `setup update` removes it and gives its roles as these lines.

The skill that spawns an agent passes its role's model. `implementer`, `planner` and `tester` also carry the `standard` preset's model in their frontmatter, so a call that names none passes when that one is the role's; `reviewer` and `runner` carry none. The plugin's `PreToolUse` hook on `Agent|Task` (`scripts/agent-model.mjs`) is the guard, not the source: it denies a call whose `model` differs from its role's (unless its prompt opens with the override line, below), and an `effort` that differs from its role's when one is set (**Efforts**), one denial giving all that is expected (never a rewrite: auto mode refuses a call a hook changed), and prints nothing when the call is already right, outside a selo project, or on a manifest that fails to parse:

| `subagent_type` | Role | When |
|---|---|---|
| `selo-flow:reviewer`, `reviewer` | `reviewer` | always, unless the override line names the call's own |
| `selo-flow:runner`, `runner` | `runner` | always, unless the override line names the call's own |
| `selo-flow:implementer`, `selo-flow:planner`, `selo-flow:tester` | `implementer`, `planner`, `tester` | always, unless the override line names the call's own, or the call names no model and the definition has the right one |
| `Explore` | `explorer` | each only when the call does not name it |
| `Plan` | `planner` | each only when the call does not name it |
| any other | — | untouched: its frontmatter, or `CLAUDE_CODE_SUBAGENT_MODEL` |

The override line: a model the person asks for a review (` --model {model}` on `review`, `fastlane`, `build`, `pilot`; « en fable » reads as it) is passed to each `reviewer` as its `model`, with `Model override: {model} (asked by the person)` as its prompt's first line. A call whose prompt opens with that line, its model the call's own, passes on it; for this work only, the person's setting is never written. A reviewer's denial names that option: `pass --model {model} to the skill`.

The lead's transcript keeps the call as written; the subagent's own transcript shows the model it ran on. A session's own model is picked by the person when creating the session.

### Efforts

How hard each role's agents think, the person's setting too, read from the same `env` block: `SELO_EFFORT_{ROLE}` (`SELO_EFFORT_PLANNER=high`), one of `low`, `medium`, `high`, `xhigh`, `max`. The resolved manifest's `efforts` holds one entry per role, `null` when unset, whatever the preset (`tester`: the implementer's when unset); an unknown level is `null` too, reported in `warnings`. A role's effort goes to every subagent selo starts for it as the Agent tool's `effort`, on whatever model it runs (Claude Code lowers a level the model does not support); `null` passes none, and Claude Code's own rules apply. The session's own effort never changes, and work the session does itself keeps it.

- **The guard** is the model hook, with the table above: no effort set for the role, no check.
- **For one review:** ` --effort {level}`, right after ` --model {model}`, on the same four commands (« en effort max » reads as it). Each `reviewer` gets it as its `effort`, with the line `Effort override: {level} (asked by the person)`, first or right after `Model override:`; the hook passes it when the level is the call's own. The role's setting is never written; a level outside the five stops the skill before any work.
- **Claude Code 2.1.292 or later:** the Agent tool has no `effort` before. On an older one, a role with an effort set has its `reviewer` and `runner` calls denied, whatever they pass: update Claude Code, or remove the setting.
- **`CLAUDE_CODE_EFFORT_LEVEL`**, Claude Code's own variable, wins over every level here.

### Flow settings

Not in `selo.yaml` either, and printed by `scripts/settings.mjs`, never by the manifest: `SELO_COMMITS`, `SELO_MERGE`, `SELO_WORKTREE`, `SELO_QUESTIONS`, `SELO_SINGLE_COMMIT`, `SELO_COMMIT_MESSAGE` (what each does: `reference/rules.md`, **Settings**), and four that no selo rule applies yet: `SELO_REVIEW` (`useful`, the default · `always`), `SELO_CODE_REVIEW` (`useful`, the default · `no` · `open` · `always`), `SELO_TARGET` (the branch a work lands on; absent or not a branch name, `target: null`: the manifest's `baseBranch`) and `SELO_REFLECTION` (`notes`, the default · `propose` · `off`). `unapplied` lists those of the four set to what selo does not do yet. The former `SELO_MODE` stands for `SELO_COMMITS` while the same file holds none.

### The agents' tools

A step's agent starts with a short list, so that its first request stays small (`agents/*.md`, `tools`): files, search, Bash, `Agent`, `ToolSearch`, the web for `implementer` and `planner`; reading, Bash and the browser's tools (Claude in Chrome, the built-in browser), loaded through `ToolSearch`, for `tester` (without either, `scripts/browser.mjs` through Bash). None has the Skill tool (its listing alone is about 23,000 characters; a skill is read as its file) nor PowerShell (`runner` has it), nor another MCP server's tools: a project whose build needs one says so in its `CLAUDE.md`, for the lead to call it. A mockup's agent stays `general-purpose`.

## Component block: ` ```component `

```yaml
kind: api                      # api | front | db | worker | lib
stack: react-express           # free text; matches a stacks/{stack}/ pack when one exists
skin: modern                   # a front's look: one of the plugin's skins/ (optional; an unknown name is an error)
layers: [db, services, routes] # the order a stage implements this component in
commands:
  build: npm run build
  test: npm test                             # the fast suite, run in full at the end of a stage
  lint: npx eslint {files}                   # {files} = the files the stage changed
  handoff: npm run export-openapi            # produces the manifest's handoff file (api stage end)
  prepare: npm run generate-client           # front stage start, from the previous handoff
  integration_tests: npm run test:integration -- --filter "{filter}"   # never run unasked
  serve: npm run dev                         # starts the dev server on PORT (a run of the app, scripts/run.mjs)
  demo: npm run demo                         # starts the demo on PORT: seeded data, what the browser test runs on
  land: node ../../scripts/bump-version.mjs  # run by landing.mjs land --yes, after the squash of a work that touches the component (below)
port: 3000                                   # the dev server's base port; a front with a port is browser-tested
demo_port: 3101                              # the demo's base port
logins: .claude/local/test-logins.md         # accounts for try (git-ignored)
reloads: true                                # its dev server picks up code changes by itself (optional; read by Selo Ops, not by selo)
```

Only `kind` and `commands.build` are required. A component without `test` gets no test step; one without `lint` gets no lint step.

`build` also guards the landings: when the base branch moved since a work was last built, `landing.mjs land --yes` runs, in the work's worktree, the `build` of each component the work touches and of those that `needs` one with a `handoff`, its `prepare` first, and lands nothing that fails (exit 8). It must check what the tests do not (types, imports), exit non-zero on an error, and write only files git ignores.

`land` is the component's own step at a landing (a version bump, a release note): `landing.mjs land --yes` runs it in the base checkout, in the component's path, after the squash merge of a worktree's work whose files touch that path, before its commit, with that work's files under the path as arguments (quoted, from the path), so it acts on that work's files only, never on another session's. It prints the files it wrote, one per line, from the component's path: they are staged and join that work's one commit. It writes nothing when it fails: a non-zero exit stops the landing (exit 1), the files staged put back to `HEAD`. A printed file another session had left uncommitted stops the landing (exit 5), their content put back; their other edits in the folder stay as they are. The command is read from the base checkout before the squash: a work that adds or changes it lands under the one the base branch holds. The dry run names the components whose command would run (`land`).

`port` and `demo_port` are base ports. A run of the app (`scripts/run.mjs`, behind `/selo-flow:run`, `try` and the project's `selo-run.mjs`) takes a slot, one per worktree that runs at the same time, and every component of slot n listens on its base port + 10 × n: slot 0 is the base ports. What runs is recorded in files, a contract with Selo Ops: `docs/runs.md`. The parser returns `port` and `demoPort` as written, and the urls computed for a slot: `url` (a front with a `port`: it is browser-tested), `serveUrl` and `demoUrl`, `http://localhost:{port + 10 × slot}`. The CLI computes them for this root's slot (its live run, else the slot it had last, else 0), `--slot N` for another; `readManifest(dir, { slot })` from a script. `port` and `demo_port` sit in the component block or in its `components` entry of `selo.yaml`.

`serve` and `demo` are what a run starts: `serve` on the dev port, `demo` (seeded data, in memory) on the demo port. Each command runs in the component's path with `PORT` (its port on the slot), `SELO_SLOT` and, for each component it `needs`, `{NAME}_URL` (`API_URL`): the stack pack's scripts read them (its `## Ports` section). `try` runs on the demo when every component it needs has one, else on the dev servers; a run's demo is held by one session at a time (`{git-common-dir}/selo/slots/{n}.demo.lock`), so two worktrees test side by side and two sessions on one worktree wait for each other. `serve` runs only when its component is not already running on the slot, so it can chain a prerequisite that needs the server stopped (`npm run db:migrate && npm run dev`).

The 1.0 keys `url`, `serve_url` and `demo_url` are still read: a `http://localhost:{port}` one gives its port, which shifts with the slot; any other url is returned as it is. `/selo-flow:setup update` turns them into ports.

## Stages

One stage per component, in the manifest's order, honouring `needs`. A stage:

1. starts with its `commands.prepare` when it has one (the front regenerates its client from the API's handoff);
2. implements the component's layers in order, tests first;
3. verifies: `build`, the stage's tests, `lint` on the changed files (the full `test` runs at the end, beside the review);
4. ends with `commands.handoff` when it has one, and one commit on the base branch.

The last stage also runs, together, the `reviewer` agent on the whole work, the full suites of every touched component and the browser test (the demo, else the dev servers), on this worktree's slot.

A project with one component has one stage; nothing in the plugin's skills knows the words "API" or "front".

## Reading the manifest from a script

```js
import { readManifest } from "<plugin root>/scripts/manifest.mjs";
const m = readManifest(process.cwd());   // walks up to the nearest selo.yaml, stopping at a .git folder
m.selo; m.name; m.baseBranch; m.models.planner; m.efforts.planner; m.components[0].commands.build; m.warnings;
readManifest(process.cwd(), { slot: 1 }).components[0].serveUrl;   // the urls of slot 1 (base port + 10)
```

`node ${CLAUDE_PLUGIN_ROOT}/scripts/manifest.mjs` from the project's root prints the resolved manifest as JSON, which is how a skill reads it without parsing YAML itself; `scripts/context.mjs {role}` prints the part a role needs, with the settings, the checkout and the work in hand.

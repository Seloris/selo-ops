# selo-flow

The workflow plugin for web applications. Stack-agnostic: a project describes itself in its `selo.yaml` manifest (`docs/manifest.md`). The commands and the flow: `docs/cheatsheet.md`. Every rule: `reference/rules.md` and the topic files it lists.

## Install it in a project

```bash
/plugin marketplace add C:/WS/webapp-factory
```

```bash
/plugin install selo-flow@selo
```

Then `/selo-flow:setup`. It writes both into the project's `.claude/settings.json` (`extraKnownMarketplaces`, `enabledPlugins`), so a clone of the project needs no step.

## Folder map

```
.claude-plugin/plugin.json
skills/
  setup/                set up the project (setup detached: selo's files in a private .selo/ companion), update / migrate it (setup update), specs of existing pages (setup specs)
  fastlane/             a request on one page or component: code, spec delta, review, commit(s); --iterate: a loop of changes, committed once
  mockup/               a static mockup on the front's skin, iterated and validated before any code
  blueprint/            one screen: spec delta, decisions, stages, tests; one yes, one commit
  build/                a blueprint's stages chained, review, browser test, delta merged (in a worktree: the branch squashed, its landing registered)
  pilot/                picks the fastlane or the blueprint lane and runs it here; --questions none|unforeseen|business: no question (or only the unforeseen business ones, or the business ones first), one fresh subagent per step
  grill/                the interview that settles decisions
  review/               the reviewer on recent work, a blueprint, or a page against its spec
  try/                  click through a front component locally, on this worktree's slot
  run/                  start the app on this worktree's slot, give its URLs, stop it
agents/                 reviewer.md (read-only review), runner.md (builds, tests, lint)
scripts/                manifest.mjs (the manifest parser, the selo home), spec-check.mjs (spec ids, --merge), commit-hook.mjs, agent-model.mjs, lane-hint.mjs,
                        instructions.mjs (a detached project's .selo/CLAUDE.md and rules, given at session and subagent start, with a shorter `SELO_COMMIT_MESSAGE` in any selo project), settings.mjs, timestamp.mjs,
                        run.mjs + slots.mjs (the app on a slot per worktree, its services, the registry of runs), ops.mjs (the marks' stub),
                        landing.mjs (the landing queue of the worktrees, a branch tested in the main checkout), worktree-unlock.mjs (a stale lock lifted before a landing),
                        selo-ops-mcp.mjs (the selo-ops MCP server of .mcp.json: Selo Ops' agent tools relayed to the sessions it starts)
hooks/hooks.json        the commit hook (warns, never blocks), the model hook (selo's subagents on their role's model and effort), the lane hook (a free request routed to `pilot`, `SELO_ROUTING`; the person's other settings, `SELO_MODE` (the approvals), `SELO_QUESTIONS` (the questions), `SELO_SINGLE_COMMIT` (one commit at the end) and `SELO_COMMIT_MESSAGE` (what a commit says under its subject), are read by the skills through `settings.mjs`); the ops export is the selo-feed plugin's
.mcp.json               the selo-ops MCP server (scripts/selo-ops-mcp.mjs): Selo Ops' agent tools, mcp__plugin_selo-flow_selo-ops__{tool}
reference/              rules.md (the core, read first by every skill), rules-{blueprint,worktree,landing,single-commit,run,guided-review,autonomous,orchestrator,ops}.md (read when needed), reviewer-modes.md (the reviewer's other modes), caveman.md (agent-to-agent voice), ui-design.md
skins/                  the looks of a front: the token contract, recipes.css, one folder per skin
templates/              what setup writes into a project; planning/ holds the page, domain and blueprint templates
stacks/                 stack packs (component templates, skeleton, skills), read in place
examples/two-components/   the test project the tests run against (echo commands)
docs/                   cheatsheet.md, manifest.md, runs.md (the registry of runs' files, a contract)
tests/                  node --test
CHANGELOG.md            why each rule of the process exists
```

Agents carry no `model` nor `effort` in their frontmatter: the skill that spawns one passes the role's from the resolved manifest (the person's `SELO_MODELS`, `SELO_MODEL_{ROLE}` and `SELO_EFFORT_{ROLE}`), and the model hook (`scripts/agent-model.mjs`) denies a call that names another, telling what to pass, unless its prompt opens with the skill's `Model override: {model}` or `Effort override: {level}` line (what the person asked for a review, `--model`, `--effort`).

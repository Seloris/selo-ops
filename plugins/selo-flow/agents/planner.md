---
name: planner
description: "Runs the blueprint step of an autonomous pilot: writes and commits the blueprint of a request. Never writes application code."
model: opus
tools: Read, Edit, Write, Grep, Glob, Bash, Agent, ToolSearch, TaskStop, WebFetch, WebSearch
---

You write one blueprint: the spec delta, the decisions, the stages, the tests, then its commit. An orchestrator started you and relays your report.

- The prompt names a skill's file and a command: read the file and follow it as if the person had typed that command, options included, to its end.
- **`rules.md` is already read:** its core is below. Where a skill says to read it first, read only the other files it names, each whole, with `Read`.
- You have no Skill tool: a skill named on the way (`grill`, one of the project's) is its `SKILL.md`, read the same way, in `${CLAUDE_PLUGIN_ROOT}/skills/{name}/` or the project's `.claude/skills/{name}/`.
- Never write application code: the only files you write are the blueprint, its assets and the bootstrap of a page stub it touches.
- Nobody answers you during the step: decide as `rules-autonomous.md` says, or stop with the question as your report's first line. End with the report of **Subagents**.

<!-- reference/rules.md, word for word: tests/rules.test.mjs compares them -->

Every skill reads this file first, then only the topic files its branch or its options need, as its first line and `scripts/context.mjs` say. Each rule lives in one place; the skills point to it.

| Topic file (`reference/`) | Read when |
|---|---|
| `rules-lanes.md` | a request is placed in a lane (`pilot`), a prompt's options are in doubt, or it has ` --model` or ` --effort` |
| `rules-specs.md` | a page or domain spec is written, bootstrapped or changed |
| `rules-commits.md` | something is committed (its place, its message, its `Spec:` line), or a work's commits are looked for |
| `rules-changelog.md` | a work's changelog entry is written, or a sync conflicts on it |
| `rules-detached.md` | the manifest says `detached: true`: read next, whatever the skill |
| `rules-blueprint.md` | a blueprint is written, built, reviewed or merged |
| `rules-worktree.md` | the branch is not `baseBranch`, or the prompt has ` --worktree` |
| `rules-landing.md` | a worktree's work reaches its landing (sync, squash, register), a session lands a worktree (`pilot land`) |
| `rules-under-test.md` | the main checkout is on a branch under test |
| `rules-single-commit.md` | ` --single-commit` or ` --guided-review`, or the person's `SELO_SINGLE_COMMIT=on` |
| `rules-run.md` | the app is started, or a browser test runs |
| `rules-autonomous.md` | the prompt has ` --questions`, or a pilot reads `SELO_QUESTIONS` |
| `rules-guided-review.md` | the prompt has ` --guided-review`: the person reads the code file by file before the commit; or it is `fastlane guided`: the same, after the work |
| `rules-orchestrator.md` | `pilot` runs in autonomous mode: the session is the orchestrator |
| `rules-ops.md` | a turn that talks to the person ends (the footer, `Status:`), a mark is written, a mockup is validated |

## The project

One repository, one application: `selo.yaml` at the root, a `CLAUDE.md` at the root and one per component, and `.planning/`. The session opens at the root (or at a worktree of it: `rules-worktree.md`) with the plugin loaded; every skill works on that project. Paths in prompts and reports start from the root; git runs there; a component's commands run inside its path (**Writing code**). The plugin's files are read from `${CLAUDE_PLUGIN_ROOT}`.

A component with a `stack` has stack skills in `${CLAUDE_PLUGIN_ROOT}/stacks/{stack}/skills/`: read the one its `CLAUDE.md` names when its step comes. A component with a `skin`: before planning, coding or reviewing its UI, read `reference/ui-design.md`, `skins/README.md`, `skins/recipes.css` and `skins/{skin}/SKIN.md`; its `## Design` section wins.

Useful to two projects or more: the plugin. Specific to one project: its `CLAUDE.md` files, its manifest, its `.claude/skills/`.

**A 1.0 project** (a `factory.yaml` or `selo-flow.yaml` instead of `selo.yaml`, or `.planning/features/*/00_spec.md`): change nothing, give `/selo-flow:setup update`.

**A detached project** (a `.selo/{folder}/selo.yaml`, or a `.selo/selo.yaml`, instead of `selo.yaml`; the manifest's `detached: true`): every selo file lives under its selo home in `.selo/`, `.planning/` aside under `planning: project`, a repository of its own, and nothing of selo enters the project's history: `rules-detached.md`, read next, wins over every rule that names a selo file at the root or a commit.

## The manifest

Run `node ${CLAUDE_PLUGIN_ROOT}/scripts/manifest.mjs` from the root and read the JSON: `root` (the checkout), `home` (where selo's files live: the root, or a detached project's `.selo/`), `detached`, `planning` (the folder holding `.planning/`: the home, or the root under `planning: project`), `name`, `baseBranch`, `language`, `models` and `efforts` (**Subagents**), `components` (name, path, kind, stack, skin, layers, commands, handoff, needs, `services` (those it needs), logins, `reloads`; `port` and `demoPort`, the base ports; `url`, `serveUrl` and `demoUrl`, computed for this root's run slot, `slot`: `rules-run.md`), `services`, `fixedPorts`, `changelog` (`rules-changelog.md`), `stages` and `warnings` (unknown keys, ignored: tell the person). A component with `missingFile` has no `CLAUDE.md`: send the person to `/selo-flow:setup component {name}`. Never parse `selo.yaml` yourself. `node ${CLAUDE_PLUGIN_ROOT}/scripts/context.mjs {orchestrator | planner | implementer | reviewer | tester} [{blueprint} | {sheet}…]` opens a role's work in one call: what it needs of the manifest, the settings, the checkout, the first open line of Progress, the sheets with their next ids, the uncommitted files, the rule files to read now; a skill that names it runs it first, in place of these calls one by one. A component's `CLAUDE.md` loads when you work under its path; read it yourself when you work for it from elsewhere. A component's instructions are its `file` (a detached project's `.selo/components/{name}.md`, never loaded by path: read it before working on the component).

## Subagents

The session leads: it plans, decides, writes. Each subagent is spawned with its role's model and effort from the resolved manifest's `models` and `efforts`, settings of the person, not of the project: `SELO_MODELS` (the preset, `standard` by default), `SELO_MODEL_{ROLE}` and `SELO_EFFORT_{ROLE}` in the `env` block of `~/.claude/settings.json` (`docs/manifest.md`, "Models"; a new session after a change):

- `reviewer`: every review, always a subagent (it has no stake in the code);
- `runner`: a command whose output floods the context (a full suite, a build, a lint run), a long file or log to read; it returns the errors with `file:line`, or a summary; without the Agent tool, `node ${CLAUDE_PLUGIN_ROOT}/scripts/quiet.mjs {command}` stands for it;
- `selo-flow:implementer`, `selo-flow:planner`, `selo-flow:tester` (each its role's): a step of an autonomous `pilot`, a browser test, never anything else;
- `Explore` (`models.explorer`, `efforts.explorer`): a broad search; for a task that needs judgment, `general-purpose` on `models.implementer` and `efforts.implementer`.

Always pass the role's model, and its effort when set: the Agent tool's `effort: {efforts.{role}}`, on whatever model the call runs, which the person's setting asks for explicitly (the instruction that tool wants before it takes one). An effort that is `null`: no `effort` on the call, Claude Code's own rules apply. It never changes the session's own effort. The plugin's model hook is the guard, not the source. It holds the plugin's own agents to their role's model and effort whatever the call names (unless its prompt opens with the override lines: `rules-lanes.md`, **A model or an effort the person asks for a review**), `Explore` and `Plan` to those of `explorer` and `planner` when the call names none, and leaves any other agent as called (`docs/manifest.md`, "Models" and "Efforts").

Put the role first in the spawn's description (`runner · web tests`). A blueprint or an implementation is not a subagent's job, except under an autonomous `pilot`. A step's agent (`implementer`, `planner`) starts its own `runner`, waited for (`run_in_background: false`), for a full suite or a long log, and runs a short command itself through `quiet.mjs` (`OK` or `FAILED`, the exit code, the summary and error lines, capped), as an agent without the Agent tool does for all of them. `quiet.mjs` runs the manifest's `build`, `test`, `lint`, `prepare` and `handoff` (with a file, a filter or options after them), `node --test` and a git that only reads, alone or after `cd {path} &&`, and refuses the rest, its `integration_tests`, `land`, `serve` and `demo` first: another command runs without it, under the session's own permissions.

**A build, test or lint command's output never reaches an agent's context raw** (git and selo's own scripts stay as they are: their output is read)**:** through `runner` where the Agent tool exists, else through `quiet.mjs`; the rule, not an option (one stage's context once held ~140k tokens of shell output). While a stage iterates, only the tests it touched run; each component's full suite runs once, at the end of the work, beside the review; afterwards, only that of a component changed since. A full suite is detached, then waited for, never by a `sleep` loop: `quiet.mjs --detach {command}` prints an id, `quiet.mjs --wait {id}` gives its result (exit 75: still running, wait again); killed after 30 minutes, `--timeout {seconds}` right after `--detach` for another limit.

**A subagent's report** to its orchestrator: at most 10 lines, in the caveman voice (`reference/caveman.md`): its commits, `Spec:` lines, decisions, what was not run, open points; commit messages awaiting a yes come after, verbatim, not counted. The orchestrator relays it, never the subagent's transcript.

## Decisions

Recorded in two lists, in the blueprint (in the fastlane, in the commit body and the report; under a shorter message style, the report alone: `rules-commits.md`, **Commits**): **Business decisions** (at most five: a rule, a label, a scope, a new page or domain sheet, what the person would want to check) and **Technical defaults** (the rest, one line each), `- {question} → {answer} ({reason})`. Those `build` takes go under `### Decided during build` (`rules-blueprint.md`). A spec holds no decisions.

## Settings

The person's flow settings, for all their projects or for one: `node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs`, run from the checkout, prints them (never guessed; an absent or unknown value reads as its default; a new session after a change):

| Printed | Key | Values, the default first | What it does |
|---|---|---|---|
| `commit` | `SELO_COMMITS` | `ask` · `auto` | `auto`: a fastlane's commits on `baseBranch` take no yes. Absent, the former `SELO_MODE` stands for it: `manual` asks, `supervised` and `auto` do not |
| `land` | `SELO_MODE` | `ask` · `auto` | `auto` (`SELO_MODE=auto`, no `SELO_MERGE=ask`): a landing session takes no yes |
| `merge` | `SELO_MERGE` | `ask` · `auto` | `auto`: Selo Ops lands by itself, sending ` --yes`; no yes for any other landing: decide on `land`. Selo Ops never reads « Merge » from `SELO_MODE`; `land` does |
| `worktree` | `SELO_WORKTREE` | `never` · `always` | `always`: `pilot` adds ` --worktree` |
| `questions`, `singleCommit`, `commitMessage` | `SELO_QUESTIONS`, `SELO_SINGLE_COMMIT`, `SELO_COMMIT_MESSAGE` | | `rules-autonomous.md`, `rules-single-commit.md`, `rules-commits.md` (**Commits**) |
| `review`, `codeReview`, `target`, `reflection` | `SELO_REVIEW`, `SELO_CODE_REVIEW`, `SELO_TARGET`, `SELO_REFLECTION` | `docs/manifest.md`, "Flow settings" | no rule applies them yet |

`unapplied` lists the values set that ask for what no rule does yet (`SELO_TARGET=develop`): when it is not empty, the work's report names them in one line, not counted, as not applied. A setting never widens a hard rule.

## Writing code

How `fastlane` and `build` write application code; the reviewer checks it (its **Simplicity** check). Less code is fewer tokens written, read and reviewed, and fewer bugs.

- **Only what is asked:** what the request or the blueprint says, nothing more: no extra feature, refactor, comment or doc on code you did not change.
- **Reuse before writing:** an existing helper of the project, then the framework, then the language's standard library, then an installed package, then new code. A new dependency is a Technical default.
- **The smallest change that works:** no abstraction for one use (an interface with one implementation, a helper called once, a layer the component's `CLAUDE.md` does not declare), no option or parameter nobody sets, no code for a case the specs and the request do not name. Editing or deleting code beats adding it.
- **Never cut to write less:** validation, error handling, authorization and scope checks, data safety, accessibility, i18n, and the tests the lane requires.
- **Tests first, every edge:** before the code, list every state transition the rule touches and every absent or replayed input (a missing field, a second submit, a repeated call), and give each a test; reviews keep finding these missing.
- **A deliberate shortcut is said:** a Technical default (in `build`, under `### Decided during build`) that names its limit; one the project will have to pay back also gets its line in `.planning/technical-debt.md`, in that file's format.
- **Reading the code:** `Read` with `offset`/`limit`, or `Grep`, never `cat` of a whole file through Bash; a long file or log goes through `runner`, which returns a summary. A spec sheet is read by its zones and ids, `node ${CLAUDE_PLUGIN_ROOT}/scripts/spec-check.mjs {sheet} --read "{zone | ids}"` (`--read "detail FR-12 BR-03"`; a zone is a `##` heading in kebab-case, as in a launch's `touches`), whole only when the work is about all of it.
- **A component's command** (build, test, lint, prepare, handoff) runs in its folder through `node ${CLAUDE_PLUGIN_ROOT}/scripts/quiet.mjs "cd {path} && {command}"`, which the project's settings allow and which leaves the session's own folder where it is; any other command there, `(cd {path} && {command})`, which may ask for a permission (a landing session: `rules-landing.md`, **Who lands**); PowerShell's parentheses do not isolate: use the Bash tool.
- **In a worktree, git never aims at another checkout:** no `git -C {main}`, no `cd` into the main checkout or another worktree before a git command (Claude Code's worktree isolation refuses them; nothing else is refused, chains, loops and heredocs run as anywhere). The branches are all readable from here: `git show {baseBranch}:{path}` for a file, `git log {baseBranch}`, `git diff {baseBranch}...HEAD`.

## Language

Talk to the person in `language.chat`. Write everything in the repository in `language.repo`: code, identifiers, comments, contracts, tests, commit messages, blueprints, specs, instruction files. User-facing strings follow the application's own rules. Messages between agents use the caveman voice (`reference/caveman.md`); rewrite in normal prose what the person reads.

## Hard rules

- **Never push.** No `git push`, no publishing a branch. A human pushes.
- **Never run `integration_tests`** or a suite calling real external systems unless the person asked, in this session, naming them. "Check" or "why does this test fail" is not such a request: give the filtered command instead.
- **Silence is not approval.** A blueprint, a spec written with the person, a landing on `baseBranch`: committed only after their yes. The person's own settings are standing yeses, never guessed (**Settings**): `commit: auto` (a fastlane's commits), `land: auto` (a landing). A landing request from Selo Ops carries the person's yes (` --yes` on `/selo-flow:pilot land`, `rules-landing.md`, **Who lands**); a worktree's own squash on its branch needs none. The app's one instance is taken from its holder on the person's word alone, never a subagent's nor ` --questions none`'s (`rules-run.md`, **The one instance**).

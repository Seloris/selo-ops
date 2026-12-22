# Changelog

Why each rule of the process exists. A rule changes with the case that motivated it; the entry says which. Newest first.

## 2026-12-22 — selo-flow 3.28.0: a registered branch tested in the main checkout before its landing (Selo Ops #306)

A project whose app runs only in its main checkout (fixed ports, one database) cannot be tested from a worktree: the person tested after the merge, on the base branch, or by moving the branches by hand, and a fix made there registered the repository's folder as a new work.

- **`landing.mjs`**: `free` and `restore {worktree}` (the worktree removed, never forced, and made again on its branch), `test` and `untest {worktree}` (the main checkout put on the branch itself, updated with the base branch and squashed again; put back on the base, `--abort` undoing an update). `add` and `resync` from the main checkout on a registered branch keep the entry's worktree, path, rank and message, the commits made on top folded in with their `Spec:` ids and the commit the work's session registered kept as `workSha`. `resync` makes a missing worktree again instead of refusing. `land` checks under its lock that the checkout is still on the base branch.
- **`manifest.mjs`**: a home in the vault is read in the main checkout's `.selo/` while a test put the companion's worktree there; the vault never changes branch.
- **`rules-landing.md`**, **A branch under test**: the update's conflict and a correction, in that checkout. **`rules-worktree.md`**: during a test, a worktree is made from `refs/heads/{baseBranch}`, never by the session's tool, which may start from the tested branch.

Version 3.28.0.

## 2026-12-22 — selo-flow 3.27.0: `fastlane guided`, a guided review taken up after the work (Selo Ops #307)

The guided review existed only when the prompt asked for it before the work began, so a session launched without it, or already merged, could no longer be read file by file. Selo Ops now launches one on any finished work and writes its list; selo-flow takes the person's first word on it.

- **`/selo-flow:fastlane guided {list file}: {message} [--worktree {name}] --questions none`** (`rules-guided-review.md`, **After the work**): the message is a reply, not a request, so no approach, no size stop and no `reviewer`; the later rounds are the usual `Guided review:` messages. A request that merely starts with the word « guided » stays a request.
- **Three ends**: not merged, the corrections are squashed into the work's commit and its landing registered again (a work never registered stays so); merged, they are a work of their own in a new worktree, with its own landing; nothing changed, no commit.

Version 3.27.0.

## 2026-12-22 — selo-flow 3.26.1: a landing session stays in the base checkout (Selo Ops #309)

A train of two worktrees landed only its first: the second had a duplicate id, renumbered and registered again as the rules say, then the session ran its suites with `cd {worktree} && …`. Claude Code keeps the folder a command ends in, so the session was moved into the worktree and told not to go back to the base checkout, the only place `land` runs from. The second work, ready, waited for another landing.

- **`rules-landing.md`**, **Who lands**: the landing session never moves into a worktree; no `cd` nor `Set-Location` into one; what must run there goes through `runner`, `git -C` or a Bash subshell. One that moved anyway says which names are left and why, and gives their landing prompt. **Conflicts** and `pilot`'s **Land** point to it where they send the session to a worktree.
- `landing.mjs` is unchanged: `land` is still refused outside the checkout of the base branch.

Version 3.26.1.

## 2026-12-22 — selo-flow 3.26.0: what a commit says under its subject, the person's choice per project (Selo Ops #297)

Every commit selo makes carried the stages, the decisions and the choices in its body: a good trace for some projects, noise in the history of others. The length is now a setting, for all the person's projects or for one.

- **`SELO_COMMIT_MESSAGE`** (`settings.mjs`: `commitMessage`): `detailed` (default, nothing changes), `short` (one or two lines) or `subject` (nothing under the subject); an unknown value is `detailed`.
- **The `Spec:` line stays** at every level where the project's commits carry one, and so do a companion's `Code:` line and the trailers, none counted: the commit hook, `spec-check` and the landing read them as before.
- **Rules**: `rules.md` **Commits**, **The message style**, over every body a rule or a skill describes; the decisions and the conflicts resolved that a shorter message leaves out go in the report, and `resync` takes no ` --note`. A shorter style only shortens: a body the team's convention requires stays.
- **Every agent hears it** (`instructions.mjs`, on `SessionStart` and `SubagentStart`): `short` or `subject` adds one paragraph in any selo project, attached or detached, so that a commit made without a skill follows it too.

Version 3.26.0.

## 2026-12-22 — selo-flow 3.25.0: an effort per role, and one for a review (Selo Ops #300)

The person sets which model each role runs on, never how hard it thinks: a planner worth a high effort and a runner that needs none ran on the same level, the session's. The effort is now a setting per role, as the model is.

- **`SELO_EFFORT_{ROLE}`** (`low`, `medium`, `high`, `xhigh`, `max`), resolved into the manifest's `efforts` beside `models`: `null` when unset, in both presets, so nothing changes until the person chooses; an unknown level is `null` with a warning. Every rule or skill that passes a role's model passes its effort when set (`rules.md`, **Subagents**).
- **The model hook** (`agent-model.mjs`) guards the effort as it does the model: `reviewer` and `runner` always, `Explore` and `Plan` when the call names none, no check for a role with none set; one denial names all that is expected.
- **` --effort {level}`**, right after ` --model {model}`, on `review`, `fastlane`, `build` and `pilot`, for that work's reviews only, passed to the reviewer with the line `Effort override: {level} (asked by the person)`.
- Needs Claude Code 2.1.292 (the Agent tool's `effort`) once an effort is set; `CLAUDE_CODE_EFFORT_LEVEL` wins over every level (`docs/manifest.md`, "Efforts").

Version 3.25.0.

## 2026-12-22 — selo-flow 3.25.0: the guided review replaces step-by-step development (Selo Ops #298)

Step-by-step development (#273) had the person validate a plan, then wait on the session at each file, tests red first: one wait per file, on code that the review and the suites would still change. What the person wants is to read the final code before it is committed. ` --guided-review` on `pilot`, `fastlane` and `build` (`reference/rules-guided-review.md`): the session develops, tests and is reviewed alone, with no plan to validate and nothing committed (it implies ` --single-commit`), then ends its turn on the work's files, in the order of the components and their layers, tests after code, for the person to validate, edit or comment in Selo Ops. Comments come all at once and bring the review back; « finished » tests again what the person edited, then commits; a test that then fails is never fixed alone.

- **The list** is JSON in `{git-common-dir}/selo/guided-reviews/{name}.json`, outside the repository; the mark is `ops.mjs guided-review {open|done} "{list file}"` (`rules-ops.md`), which replaces `ops.mjs step`.
- **Autonomous `pilot`**: the subagents run as without the option; the last one stops before the merge and the commit, the orchestrator marks, ends its turn, and passes each reply word for word (`rules-orchestrator.md`, **Guided review**). An interactive `pilot` stops at the blueprint's commit as usual, its `Next:` prompt carrying the option.
- **` --step-by-step` is gone**, with no alias: a prompt that still carries it stops before any code and gives the same prompt with ` --guided-review`; ignored, it would commit code the person meant to read.

Version 3.25.0.

## 2026-12-22 — selo-flow 3.25.0: the version bump belongs to selo-ops' landing script

The component's `land` command is gone from `CLAUDE.md`: it never ran, the plugins not being components of `selo.yaml`.
`scripts/land.mjs after` folds the fragments and bumps the version instead.

## 2026-12-21 — selo-flow 3.24.0: a detached project's selo home in the vault; planning: project keeps its .planning in its repository

Two changes to a detached project, released together. Its selo home needed a private companion repository, when the person already has one, versioned and synced: Selo Ops' vault (`project` BR-37, blueprint `2026-12-21-companion-vault.md`). And detaching took everything out, when a team (Kookiz, Selo Ops #289) versions its own specs, blueprints, mockups and changelog in `.planning/`, with `Spec:` lines: only selo's manifest and instructions had to leave its repository (`project` BR-41, blueprint `2026-12-21-partial-detach.md`). A project already detached in `.selo/` is read and landed as before, no migration; an attached project is unchanged.

The home in the vault:

- **The selo home** (`manifest.mjs`): `{vault}/Artefacts/{folder}`, on the vault's current branch, recorded in the project's git folder (`{git-common-dir}/selo/home.json`), never in its checkout; the resolved manifest adds `vault`. A worktree holds the vault's own worktree at `{worktree}/.selo`, on `{folder}/{branch}`. `spec-check`, `instructions.mjs` and the launcher follow; the launcher runs only the base checkout that records its home.
- **`landing.mjs`**: `home {vault} {folder} [--existing]` makes and records the home (`--existing`: the same project on a second machine), a taken folder or branch name refused; `land` lands nothing (exit 3) while the vault is on no branch or mid-merge, -rebase or -cherry-pick.
- **The commit hook** keeps a commit made in the vault to the project's folder, never the person's notes.
- **`/selo-flow:setup detached`** takes the vault when Selo Ops has one, else the shared companion in `.selo/`; a conversion too.

`planning: project`:

- **The manifest**: a detached project's `planning: project` (`home` by default) keeps `.planning/` at the checkout's root, tracked in the project's repository; the home holds only `selo.yaml`, the instructions, the rules, `VERSION` and the launcher. The resolved `planning` is the folder holding `.planning/`, given to scripts by `findPlanning(dir)`. Another value, or `project` on an attached project: a warning, ignored.
- **`spec-check`** reads the sheets and blueprints at the root; `--merge` and `--renumber` work in the project's repository.
- **The commit hook**: a project commit may hold `.planning/…` and a `Spec:` line, checked as attached; another selo path or a `Code:` line is still refused, and so is a companion commit taking a file of the home's `.planning/`, by its folder too (its removal passes). The mode is read from the home: from a session opened in the vault, and in a worktree whose companion is not made yet. In every detached mode, a `git -C {dir} add` before the commit now counts as a `git add` does.
- **Landing**: the fragment is read from the project's branch, and the project's squash keeps its `Spec:` line, and `resync`'s `--note`.
- **`/selo-flow:setup detached --planning project`**: writes the key and no `/.planning/` exclude line. Converting moves only `selo.yaml`, the tracked `VERSION` and launcher, and the `component` block of each component's `CLAUDE.md`; `.planning/`, the root `CLAUDE.md`, `.claude/rules/` and `.claude/settings.json` stay as they are.
- **Putting a setup back** (`setup/detached.md`), whatever the mode: untracked files copied back from the home, tracked ones restored, the home removed last, once both are checked; a `git restore` naming an untracked `selo.yaml` restored nothing, and the home then went with the only copy.
- **`/selo-flow:setup update`** writes a missing `.planning/` file at the root, in a project commit, and rewrites only the `detached` block of a converted home's `CLAUDE.md`.
- **Rules**: `rules.md` « A detached project », `rules-worktree.md`, `rules-landing.md`, `docs/manifest.md`, `templates/detached.md`. Tests: `manifest`, `spec-check` (commit hook included), `landing`, `launcher`, `instructions`. selo-feed's copies follow.

Version 3.24.0.

## 2026-12-21 — selo-flow 3.23.0: one shared companion, one folder per detached project; setup detached converts an attached project

A person with several detached projects needed one private repository per project, and a project already set up with selo had no way to become detached but by hand. The companion is now shared: each detached project holds one folder of it on its own branch (`project` BR-28, BR-29, blueprint `shared-companion`), and `/selo-flow:setup detached` converts an attached project (`project` BR-23). A companion of its own, made before, is read and landed as before: no migration.

- **The selo home** (`manifest.mjs`): `findRoot` also stops on a folder holding one `.selo/{folder}/selo.yaml` (a root's own `selo.yaml` wins, then `.selo/selo.yaml`; two folders checked out in one clone: the manifest's error); the resolved manifest adds `folder`, `companion` (the clone) and `companionBranch` (`{folder}/{baseBranch}`, an orphan branch holding that folder only). `spec-check`, `instructions.mjs` and the launcher (`node .selo/{folder}/selo-run.mjs`) follow the folder.
- **The commit hook**: a companion commit touches its project's folder only, never another's nor the companion's top (BR-29). A detached project's commit may delete a root selo path (named: gone from disk; staged: `git rm`), never add one: the conversion's removal commit.
- **Companion worktrees and landing** (`landing.mjs`): `folder {companion path} {name}` checks a folder before setup makes it (one git branch segment, not starting with `.`; taken when a branch is under `{folder}/`, is named `{folder}`, or holds `{folder}/` at its top); `companion`, `add`, `land`, `resync` and `prune` branch from and land on `companionBranch`, the changelog and fragments under the folder.
- **`/selo-flow:setup detached`** (`skills/setup/detached.md`, `templates/detached.md`): asks the folder (the project repository's folder name by default; a taken one asked again, even under ` --questions none`), writes every file under `.selo/{folder}/`. On an attached project it converts: the tracked selo files copied under the folder (the root `CLAUDE.md` with the detached block, components' `CLAUDE.md` as `components/{name}.md`, `.claude/rules/` as `rules/`), one companion commit, then one project commit in the team's convention removing them and the selo parts of team files (marketplace, plugin and permissions in `.claude/settings.json`, the contributing block, the `app` scripts); refused while a worktree is open, a landing entry waits or a selo file has uncommitted changes. The history is never rewritten.
- **Rules**: `rules.md` « A detached project » (paths under `{home}`, git, worktrees, never pushed: the person pushes the project's branch `{folder}/{baseBranch}`), `rules-worktree.md`, `docs/manifest.md`, `setup update`. Tests: `manifest`, `spec-check` (commit hook included), `landing`, `launcher`, `instructions`. selo-feed's copies follow.

Version 3.23.0.

## 2026-12-21 — selo-flow 3.22.0: a detached project, selo's files in a private companion repository

A team repository (Cookies) must show nothing of selo: no file, no `Spec:` line, no changelog, no convention of it. Its selo files now live in `.selo/`, a repository of its own nested in the checkout and left out by `.git/info/exclude` (its blueprint `2026-12-19-detached-project.md`, `project` BR-21, BR-22). An attached project is unchanged.

- **The selo home** (`manifest.mjs`): `findRoot` stops on a folder holding `selo.yaml` or `.selo/selo.yaml` (from inside `.selo/`, the checkout around it; a root's own `selo.yaml` wins); `seloHome(root)` and `findHome(dir)` give the home; the resolved manifest adds `home` and `detached`, and a detached component's instructions are `.selo/components/{name}.md` (its `file`). `spec-check` reads the companion's sheets, blueprints and worktrees, runs git there (`next`, `--merge`, `--renumber`); `run.mjs` and the launcher (`node .selo/selo-run.mjs`, run from the root) find the checkout; the lane and model hooks see a detached project as a selo project.
- **The commit hook**: a commit in `.selo/` is checked from the home as before; a commit of the project's own repository asks no `Spec:` line, and one that names or stages a selo path (under `.selo/` by any path form, or a root-level `.planning/…`, `selo.yaml`, `VERSION`, `selo-run.mjs`) or whose message has a `Spec:` or `Code:` line is denied (the hook's one refusal), in a worktree whose companion is not made yet too.
- **Instructions by hook** (`instructions.mjs`, on `SessionStart` and `SubagentStart`): `.selo/CLAUDE.md` and `.selo/rules/*.md` given as context to the session and to each subagent under Claude Code's cap on a hook's context (8,000 characters: the home's `CLAUDE.md` whole when it fits, else its head and a line to read it whole; each rule as one line to read); a worktree without its companion is told to make it; nothing in an attached project. `manifest.mjs` names such a worktree, and warns when the companion has no branch named after the base branch.
- **Companion worktrees and landing** (`landing.mjs`): `companion {worktree path}` adds `{worktree}/.selo` on the worktree's branch (a script, so a worktree's session can do it); `add` records the companion's squashed commit as `companion` and reads the fragment from it; `land --yes` checks both sides before either commits, commits the project's squash, then the companion's with a last body line `Code: {hash}`, and removes both worktrees and branches; `resync` merges both branches before squashing either (the note never in the project's commit); `prune` keeps an entry whose companion's work is not landed; the project's commit drops a body in selo's format; a companion commit failing after the project's keeps that commit on the entry, and the next `land` lands the companion alone; `companion` reuses an old companion branch only when it adds nothing (or the work is resumed) and prunes stale companion records.
- **`/selo-flow:setup detached`** (`skills/setup/detached.md`, `templates/detached.md`): the companion cloned or `git init`ed, the exclude lines, every selo file under `.selo/`, the plugin in the person's user settings, the team's commit convention asked; one companion commit, nothing in the project.
- **Rules**: `rules.md` « A detached project » (paths, instructions, git, worktrees, landing), pointed to from the project, the manifest, the changelog, where commits go, `rules-worktree.md`, `rules-landing.md`, `rules-single-commit.md`, `rules-run.md`; `setup update` knows the home. Tests: `manifest`, `spec-check` (commit hook included), `landing`, `launcher`, `lane-hint`, `instructions`. selo-feed's copies of `manifest.mjs`, `spec-check.mjs` and `commit-hook.mjs` follow in its own stage.

Version 3.22.0.

## 2026-12-21 — selo-flow 3.22.0: step-by-step development (Selo Ops #273)

A person who wants to follow a feature as if coding it had only two choices: read the whole diff at the end, or iterate on the running app with no tests. ` --step-by-step` on `pilot`, `fastlane` and `build` (`reference/rules-step-by-step.md`): the session announces its dev plan (test files first, then the code in the order of the components and their layers, the files reused unchanged; a build: one plan per stage), then writes one file per turn, each validated, edited or commented by the person in Selo Ops before the next. It runs in the person's own session, never a subagent, whatever ` --questions`; a step turn ends on `ops.mjs step {plan|file|change|done} {plan file}` and its `Status:` line, never a question nor the footer (`rules-ops.md`); the plan is JSON in `{git-common-dir}/selo/steps/{name}.json`, outside the repository, which selo-feed copies into the export. The session never changes the plan alone, a failing test on a validated file reopens it, and the commits stay as the lane makes them. Tests in `rules.test.mjs`.

Version 3.22.0.

## 2026-12-16 — selo-flow 3.21.1: a copy of manifest.mjs that ships no skins checks none

`scripts/manifest.mjs` checks a component's `skin` against `skins/` only when that folder exists. selo-feed's byte-identical copy has no `skins/`, so it refused every skinned project: Selo Ops showed `names unknown skin "aurora"` on the project. selo-flow, which ships the skins, still refuses an unknown one. Copied to selo-feed.

Version 3.21.1.

## 2026-12-10 — selo-flow 3.21.0: the review's lots 4 and 5, big runs, tools and the version's owner (W4, W6, W7, W10, W14)

The selo review of 2026-12-10 found autonomous runs that grow and repeat themselves: an implementer at 180-258k tokens per call fixing review findings in its biggest context, fastlanes forced on blueprint-sized work, a build's end spending three or four fresh subagents on mechanical lines, progress notes nobody reads, a `try` that stopped the app before comparing the mockup and polled every 15 s, and a plugin version that no actor owned (two worktrees on the same version merge without conflict and the cache, keyed by version, never updates).

- **Big fastlanes** (W4): an autonomous fastlane, a forced ` --fastlane` included, whose exploration estimates more than about 300 lines or several pages stops before any code, and `pilot` runs the blueprint lane (one fresh subagent per stage). Its report gives its diff size and files; over about 300 lines, the review's fixes go to a fresh subagent given the findings and the files, not back to the implementer (`rules.md` **The size**, `rules-orchestrator.md` **Fastlane**, fastlane's **Autonomous mode**).
- **One finish run** (W6): once a build's stages are done, `pilot` spawns the reviewer and the tester in one message, then one run `/selo-flow:build {blueprint} --review … --browser …` that fixes, runs the suites, ticks `Review` and `Browser test`, merges the delta and commits (in a worktree, squashes and registers the landing); `pilot` ticks a `[-]` Browser test itself (no front changed, ` --no-browser`). A fix that changed a front stops it before the merge for the browser re-round.
- **Shorter autonomous text** (W7): between steps the orchestrator writes one `Status:` line; its report is 5 lines, then the Business decisions (at most five); the rest stays in the commit bodies. Same cap on an autonomous fastlane's step 13.
- **`try`** (W10): the mockup compared before the stop, read as a file (never opened nor screenshotted), one cap of 3 screenshots in all; `run.mjs --wait {s}` retries a busy demo inside the script (every 5 s), `try` passes `--wait 600` instead of polling. Test in `run.test.mjs`.
- **The version's owner** (W14): a component's new `land` command (`docs/manifest.md`), run by `landing.mjs land --yes` in the base checkout after the squash of a work that touches the component, given that work's files there, its printed files joining the work's one commit; a printed file another session had left dirty stops the landing (exit 5), their content put back, their other edits left alone; the dry run names the commands that would run (`land`). The command is read from the base branch before the squash. webapp-factory uses it for its plugins: `scripts/plugin-version.mjs [dir] [file…]` folds the `changelog.d/*.md` fragments named (never another session's) into `CHANGELOG.md` and bumps `plugin.json`. This entry was written as a fragment and folded by hand in its worktree, since the base branch had no `land` command yet; the next landings bump through it. `manifest.mjs` knows the key (copied to selo-feed). Tests in `landing.test.mjs` and `scripts/plugin-version.test.mjs`.
- Known, not changed: the marketplace is the live folder `C:\WS\webapp-factory`, so an uncommitted change there is already in service (noted in `CLAUDE.md`).

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.21.0.

## 2026-12-10 — selo-flow 3.20.0: the selo-ops MCP server, Selo Ops' agent tools without curl

The orchestrator and dev-agent sessions Selo Ops starts called its API with curl: a prompt spelling routes, headers and JSON by hand, each call a Bash permission and a chance to get the body wrong. Selo Ops now publishes its agent tools as a catalogue (its blueprint `2026-12-10-orchestrator-tools.md`); selo-flow ships the proxy that turns it into MCP tools, named `mcp__plugin_selo-flow_selo-ops__{tool}` in the prompts.

- **`.mcp.json`**: a stdio server `selo-ops`, `node ${CLAUDE_PLUGIN_ROOT}/scripts/selo-ops-mcp.mjs`, in every session of a project with the plugin.
- **`scripts/selo-ops-mcp.mjs`**, dependency-free, knows no tool: `tools/list` relays `GET {base}/v1/agent-tools` each time (`{name, description, inputSchema}` of each entry), so a tool added in Selo Ops needs no plugin release; `tools/call` sends the entry's `method` to `{base}{path}`, a `GET`'s arguments as query string, any other's as JSON body; a non-2xx or a network error comes back with `isError: true` and the problem details or the error. Base URL `SELO_OPS_URL`, default `http://127.0.0.1:3900`, never `PORT` (a project's own server reads it). Every request carries `X-Selo-Session-Id` from `CLAUDE_CODE_SESSION_ID`: Selo Ops decides from it who may call what.
- Selo Ops unreachable, or without the catalogue yet (404): no tool listed, no error; a session outside Selo Ops just sees none. Tests: `selo-ops-mcp.test.mjs`, against a fake HTTP server.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.20.0.

## 2026-12-10 — selo-flow 3.19.0: the review's lot 3, a lighter fixed context (W3)

The selo review of 2026-12-10 (#232) found that every selo-flow session paid for text only some branches need: an interactive `pilot` read its whole autonomous pipeline, a `review`, `try` or `run` in a worktree read the whole landing, a fastlane read its iterate loop, a `setup` its update steps. No behaviour changes: every rule keeps its wording and lives in one place; only the pointers to it change.

- **The orchestrator sheet**, `reference/rules-orchestrator.md`: `pilot`'s autonomous mode (the orchestrator, its mockup relay, prerequisites, lane choice, business questions, pipeline, worktree landing, report, stop, rules), read only when `pilot` runs autonomous. `pilot`'s `SKILL.md` keeps the mode, the input, `land`, the interactive mockup step and the interactive mode (20 102 → 8 733 bytes).
- **`rules-worktree.md` cut in two:** the worktree variant and the choice of the checkout stay (14 802 → 4 668 bytes); **Who lands**, the landing entry, **Conflicts** and **The landing** go to `reference/rules-landing.md`, read when a worktree's work reaches its landing (fastlane step 12, build's last step) or by `pilot land`, which now reads that sheet alone. The `refs/heads/{baseBranch}` rule goes with them: it names the landing's git commands.
- **Lighter skills:** fastlane's iterate mode moves to `skills/fastlane/iterate.md`, read with ` --iterate`; setup's update steps to `skills/setup/update.md`, read on `setup update` (as `from-1.0.md` already was).
- `rules.md`'s topic table, each skill's first line, the cross-references (`rules-autonomous.md`, `rules-ops.md`, `rules-single-commit.md`, the mockup's relay, the project template's `CLAUDE.md`, the scripts' comments) and `tests/rules.test.mjs` follow.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.19.0.

## 2026-12-10 — selo-flow 3.18.0: the review's lot 1, the landing (W1, W2, W13, W15)

The selo review of 2026-12-10 found release trains that stall: a dry run of `land a b c` said « clean » then conflicted on the second name (trains 1e56030d, 3edb41b3), every pair of worktrees landed the same day conflicted on `changelog.md`, duplicate ids took about eight manual steps to fix, stale entries stayed in the queue, and a landing session read all of `rules.md`.

- **Changelog fragments** (W1), behind the manifest's new `changelog` key: `file` (the default, unchanged), `fragments` (a worktree's work writes `.planning/changelog.d/{worktree}.md`, never `changelog.md`; `landing.mjs land --yes` folds it under today's heading inside that worktree's own squash commit, so no extra commit and no new race; `changelog.md` joins the dirty check and the `--only` list) and `fragments-keep` (the fragments land as they are, for the project's release script: selo-ops opts in by its `selo.yaml` alone, its `bump-version.mjs` folding them under a version heading). The fragment's format is selo-ops': entry lines only, any kind word; a malformed one stops its landing, exit 1, nothing written; a commit that fails after the fold puts `changelog.md` and the fragment back to HEAD. `landing.mjs add` takes the entry from the fragment.
- **A chained dry run** (W1): `land a b c` without `--yes` checks b against the tree a would leave, c against a+b (`git merge-tree` and `commit-tree` objects only, no ref, no index), conflicts and duplicate ids alike.
- **`spec-check --renumber {sheet}`** (W2): moves the branch's ids that the base's sheet defines with another rule to the next free ones, with every reference the branch wrote (the lines the base lacks, in the sheet and in the files the branch changed; word boundaries, one pass; citations of another sheet untouched), and logs the mapping and the files it wrote for `resync`. A clash is an id defined twice in the merged sheet, or added since the merge base: an id the branch only edits (`~`) is never moved. Bare ids it renamed outside the sheet come back as `ambiguous`, for the session to check. A second definition with the same rule text is no longer a duplicate id but `repeated` (the false « BR-11 duplicate id » of 3edb41b3), one copy to delete; the commit hook reads it the same way.
- **`landing.mjs resync {worktree} [--note]`** (W2): from the base checkout, merges the base branch into the worktree (a conflict: exit 3, the files, the worktree left mid-merge), then, once resolved, re-squashes onto the base with the entry's message (renumbered ids renamed in its `Spec:` line, the note appended, the files `--renumber` wrote staged and nothing else) and registers the entry again; a branch moved since its entry is refused (exit 4), another tracked edit in the worktree too (exit 5). `rules-worktree.md`'s exit 3 is now `resync`, resolve, `--renumber`, `resync`, `land`.
- **`landing.mjs prune`** (W13): removes the entries whose branch is gone or whose work is already in the base (an ancestor, or a merge that leaves the base's tree unchanged); `land` runs it first (a dry run only says it), a name it pruned reported `pruned` without stopping the train. A worktree folder gone is no reason: `land` lands from the branch and deletes it. No new status: the statuses stay `ready`, `landing`, `failed`.
- **`/selo-flow:pilot land {worktree…} --yes`** (W15): the yes given in the prompt; the rules say « a landing request from Selo Ops » (it carries `--yes`) instead of « Selo Ops' dev agent ». `pilot land` reads `rules-worktree.md` alone, not `rules.md`, toward a landing session under 0.6 M tokens.
- Not done: keeping a provisional `+` id that no other work holds (`planMerge` still renumbers from `next`; keeping it needs every worktree's id set, not their maximum, and contradicts the `--merge` test that moves FR-40 down to FR-08).

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session; selo-ops adds `changelog: fragments-keep` to its `selo.yaml`. Version 3.18.0.

## 2026-12-10 — selo-flow 3.17.0: the review's lot 0, small fixes (W5, W8, W9, W11, W14, W16)

The selo review of 2026-12-10 found a landing that fails on a file deleted on both sides, a landing lock any waiter steals after 30 s, rules that contradict each other or the scripts, and a hook that warns about commits in another repository.

- **`landing.mjs land`** commits only the entry's files the `merge --squash` staged: a file deleted on both sides is not staged, and `commit --only` refused it (« pathspec did not match »). A failed merge or commit restores the entry's staged files from HEAD, and only them, so the shared checkout is not left holding the squash and another session's staged or unstaged changes survive (`git reset --merge` would wipe them). The checks, the merge and the commit run in one lock on the landings folder, and every lock on that folder waits up to 2 min and holds 10 min before a waiter calls it stale: `slots.mjs`'s 30 s default let an `add` steal the lock from a live merge.
- **`landing.mjs add`** is refused on the checkout of the base branch: run there, it registered an empty entry named after the repository. **`land`** takes a worktree by its branch too, as `rules-worktree.md` already said.
- **fastlane's verify step** runs the work's tests only; the full suites run once, at step 8, as `rules.md` **Subagents** says (step 6 ran them in full, so they ran twice). The autonomous fix pass now runs step 8 for every touched component, since step 6 no longer covers them. `manifest.md`'s stage and the cheat sheet say the same.
- **`Next:` lines** follow `rules-ops.md` (a step that builds goes through `pilot`): `build` gives `/selo-flow:pilot {file}`; a fix-findings prompt carries the findings' text, without backticks, since the findings live only in the session that reviewed: said once in `rules-ops.md`, pointed to from fastlane, review and the reviewer; fastlane sends a blueprint to `/selo-flow:pilot {file}`.
- **`quiet.mjs`** runs the command in Git Bash on Windows when `SHELL` names an existing file (cmd.exe failed on `FOO=1 node …` and single quotes), every argument but a plain word single-quoted there (no glob, tilde or brace expansion), and takes `--timeout {seconds}`: exit 124, the command's whole process tree killed (`taskkill /T` on Windows, its process group elsewhere), since a kill of the shell alone left its children running. `templates/settings.json` allows `quiet.mjs` and `worktree-unlock.mjs`, which the skills run.
- **`commit-hook.mjs`** finds the project from the command's `git -C {dir}` or last `cd {dir}` before the working folder: a commit in another repository got this project's `Spec:` warning.
- **`rules-single-commit.md`** (and the cheat sheet): in a worktree, no `Dirty at start` snapshot and no `· files:` lines; no other session writes it, so `git status` is the work's list. They stay on the base branch.
- Stale text: the mockup's meta is `selo:mockup`; the cheat sheet's prefix is `/selo-flow:`; `pilot`'s **Stop** no longer forbids a second subagent on a step (its **Business questions** and **Pipeline** use one); `rules-ops.md` says the no-footer-on-a-question rule once. The `specPath` test's fixture gets its `selo.yaml`.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session; re-run `/selo-flow:setup update` for the new allow entries. Version 3.17.0.

## 2026-12-08 — selo-flow 3.16.1: a worktree reads its landing entry, never marks it landing

selo-ops #228 (found by its fix, selo-ops 4de90c7b): tools-factory's entry `resizable-window.json` stayed `landing` with no landing running. Its own worktree session ran `landing.mjs landing resizable-window` 23 s after `add`, to check the entry; that command writes, it moves the entry to `landing`, and nothing moved it back.

- **`landing.mjs show {worktree}`**: the entry, read only; no entry: exit 6 (as `land`), the existing entries named. `rules-worktree.md` step 3: the entry is checked with `show`, never with `landing`.
- **`landing.mjs landing`** is refused outside the checkout of the entry's `baseBranch`, the same check as `land`.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.16.1.

## 2026-12-08 — selo-flow 3.16.0: the old option forms are no longer read

The review fixes of selo-ops #224 (S-E): the skills, rules and docs still read the forms 2.12.0 replaced, ` — {name}` (an em dash) for `--{name}` and ` --autonomous` for ` --questions none`, kept only for Selo Ops and prompts written before. Selo Ops writes only `--{name}` and `--questions` since selo-ops 84cd99e2, so the aliases were rules every skill carried for nobody.

- **Removed**: `rules-autonomous.md`'s **Old forms, still read**, and its pointers in `rules.md` (the **Arguments** paragraph, the topic table), `rules-ops.md` (**The next steps**), `cheatsheet.md` and `run`'s arguments; `manifest.md` names `pilot --questions none`. The `--{name}` forms and `--questions` are unchanged.
- **Merge order**: merge only once selo-ops' branch `worktree-dev-agent-review-fixes` is on selo-ops' main and Selo Ops runs that build; an older Selo Ops still writes the old forms.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.16.0.

## 2026-12-08 — selo-flow 3.15.0: lighter runs, a scripted landing, no spec id clash between worktrees

A review of 51 selo-ops sessions (#224, Selo Ops' API) measured where runs spend. In a fastlane the implementer subagent is about 90 % of the tokens (#222: 14.9 M of 16.7 M) and its context swells from 44k to 348k (#213): whole files read through `cat`, screenshot loops in the browser test, and `rules.md` (55 KB, about 14k tokens) read whole by every subagent and re-sent at every call, its "read only these sections" having no effect. Two parallel worktrees took the same ids (#221 and #222: ticket BR-20, workbench FR-61; #204 and #211: FR-164): `next` saw the local sheet only, and the clash surfaced only because code files also conflicted. The landing's step 4 was rebuilt by hand from a 2.4 KB paragraph (patched six times in three weeks), and Claude Code's worktree isolation refused 85 commands (`cd … &&`, `git -C`, heredocs, loops).

- **`rules.md` split**: a core (26.5 KB) plus topic files read only when needed: `rules-blueprint.md`, `rules-worktree.md`, `rules-single-commit.md`, `rules-run.md`, `rules-autonomous.md`, `rules-ops.md`; the reviewer's other modes in `reviewer-modes.md`; setup's 1.0 migration in `skills/setup/from-1.0.md` (no 1.0 project left). Each skill names on its first line the files its options and branch need; rules restated in four to six skills are pointers now. Skill descriptions cut to about 300 characters (they ride in every session).
- **Writing code**: read with Read offset/limit or Grep, never `cat` a whole file; a long file or log goes through `runner`. In a worktree, one simple command per call. Test-first lists every state transition and absent or replayed input the rule touches (the reviewer's most repeated finding).
- **Browser test**: a fresh `tester · {front} try` subagent, at most 3 screenshots, returns the gaps only; build takes them as `--browser {gaps | none}`. `try` opens a new tab first.
- **Spec ids**: `spec-check`'s `next` counts the same sheet in every worktree on disk and every worktree's open blueprints. `landing.mjs land {worktree}… [--yes]` scripts step 4 and refuses a duplicate id in the merged tree (exit 3); the branch's ids are then renumbered and the branch re-squashed. `/selo-flow:pilot land {worktree…}` runs it from the base checkout. A worktree whose session is live is kept, not an error.
- **Fewer reruns and handoffs**: the full suites after the landing's sync only when the sync changed a touched component; after review fixes, only the components they changed. In a worktree, an autonomous fastlane stops before its review, so pilot no longer re-squashes. Reports: a subagent's at most 10 lines, the end report answer first in at most 5.
- **Hooks**: the commit hook loads its parsers only on a commit, and no longer warns on a commit of `plugin.json`, `package.json`, `package-lock.json` or `CHANGELOG.md` alone; the lane hint skips prompts under 5 words or ending with `?`. Marks `commit`, `merge`, `review` and `try` are derived by selo-feed (3.9.0); the skills dropped them.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.15.0.

## 2026-12-07 — selo-flow 3.14.0: a review on the model the person asks, the role setting untouched

A person whose `reviewer` role is Opus asked « Faire une revue complete de tout le code en fable » (#214). The `/selo-flow:review` session called `Agent(selo-flow:reviewer, model: fable)` five times; the model hook denied each (`reviewer` and `runner` always take their role's model), no reviewer ran, and the only way out was to change the person's reviewer role, for every later review too. A model asked explicitly for one review must apply to that review only.

- **` --model {model}`** on `review`, and on `fastlane`, `build` and `pilot` for their review step; a request naming a model for the review (« en fable », « avec opus ») reads as it (`rules.md`, **A model the person asks for a review**). The skill spawns every `reviewer` on it, the prompt's first line `Model override: {model} (asked by the person)`.
- **The hook** (`agent-model.mjs`) lets a call through on another model than its role's only when its prompt carries that line, naming the call's own model. Without it, the role is enforced as before, `runner` included. The check covers every role the hook guards: the smallest change, and nothing passes without the line.
- **A denial** now names that option (`pass --model {model} to the skill`), not only the role setting. The person's or project's setting is never written. `docs/manifest.md` ("Models") and the cheatsheet say it. selo-feed is untouched: `agent-model.mjs` is not a shared script. Tests: `agent-model.test.mjs` (red before this change).

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.14.0.

## 2026-12-05 — selo-flow 3.13.2: no done footer while a work is paused

A session showed « Job done » while its mockup still waited for validation (Selo Ops #206). A pilot drawing the « Serveurs » mockup (#202) ended its turns with `Status: … en pause` and `Autre chose, ou on valide ?`; the person then asked a side question, and the two turns that answered it ended with the done footer, nothing committed. The export read `job-done`, so Selo Ops showed the work done while it was neither validated, coded nor committed. The replay, from the rules as they stood: the side question carries no skill, so its turn is a free request; « a free request answered without a commit ends with the recap line alone » gives it the footer; the status line's list (a question, a commit waiting for its yes, a failure, a stop, a turn of a mockup loop) did not name a turn answered aside, and the mockup's « never a footer » covered the loop's own turns only.

- **A paused work** (`rules.md`, **End of turn**): while a skill's work waits on the person in this session (a mockup or iterate loop, an open question, a commit or a blueprint waiting for its yes, a landing question), a turn answering anything else never ends with the footer. It ends as the work's own turns end: its `Status:` line, then its open question again when it still waits (a commit's code block again). The footer comes only when the work itself ends. The free-request bullet now reads « with no work paused in the session ».
- `mockup`, `fastlane` (its iterate loop and its commit yes), `pilot` (the autonomous mockup step), `blueprint` (its one yes) and `build` point to it; the rule is worded once. The project `CLAUDE.md` template's « Done footer » paragraph (its `workflow` block) says it too, so `setup update` keeps it in the projects. Test: `rules.test.mjs` (red before this change). selo-feed is untouched: its export reads the footer right, the turns wrote the wrong one.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.13.2.

## 2026-12-05 — selo-flow 3.13.1: the commit hook reads the message file of -F / --file

A commit whose message came from a file (`git commit -q -F body.txt`, Selo Ops #207) got a false « no `Spec:` line » warning, and its ids went unchecked: the hook read the command alone. It now reads the file of `-F {file}`, `-F{file}`, `--file {file}` and `--file={file}`, from `git -C {dir}`, else a `cd {dir}` before the commit, else the working folder, and checks it with the `-m` texts as before. `-F -` (stdin) or a file it cannot read: no `Spec:` warning at all, since it cannot know. Still a warning, never a block. `commit-hook.mjs` is copied to selo-feed (3.7.3). Tests: `spec-check.test.mjs`.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.13.1.

## 2026-12-03 — selo-flow 3.13.0: a registry of runs, services, fixed ports

Selo Ops is to show and drive each project's dev servers (Selo Ops #202, page « Serveurs »). The slot files did not say who had started a component, a crash read as a stop, the output was nowhere once the session had gone, and what a project needs beside its components (a storage emulator) was started by a hook selo did not see. The files become the one source, and a contract: `docs/runs.md`.

- **Per component:** `startedBy` (the session, Selo Ops with `SELO_STARTED_BY=selo-ops`, else a terminal; per component, two sessions can share a slot), `startedAt`, `readyAt`, `supervisor`, `log`. **`exited`**, apart from `components` so an older reader never takes an ended server for a running one: the last exit per name and mode, its code, `asked` or not, and `stoppedBy` when it was (the form of `startedBy`; the person's addition: who stopped, not only who started). The process that asks for the stop writes it before the kill, a service's too; a refused kill takes it back and `--stop` exits with code 1.
- **Logs on disk**, under the git common dir: 2 MB, one rotation, fresh at each start.
- **`services`** in `selo.yaml`: fixed port, one per repository, named in a component's `needs`, never a stage. Detached, so it outlives the run. A keeper process holds its output rather than the log file itself: with the run gone, something must still cap the log and record the exit. It is launched through a process that exits at once, because `taskkill /T` (a session ending its background command) follows the parent pids. The service runs in the main checkout: one set of data, and a worktree it would otherwise hold open can be removed. `--stop` stops it only by name; one started outside selo is never stopped. Its recorded pid is proven by the process's start time, not by the port: a service gone silent must be neither started twice nor left impossible to stop, and a pid reused since never killed.
- **`fixed_ports: true`**: projects whose commands ignore `PORT`. Slot 0 in every checkout, a second one refused with code 3 and the holder's folder.
- **`reloads`** in a component block, for Selo Ops only; **`run.mjs --status`**, the records and `live` in JSON.
- Fixed on the way: a run whose only component exited before answering could end with code 0 and no message; the last lines of a crash could be lost. The run tests picked ports in ranges Windows reserves.
- Additive: a 3.12 reader still reads the slot files. But a 3.12 parser refuses a `needs` that names a service: update both plugins before a project adopts `services`. `manifest.mjs` and `slots.mjs` are copied to selo-feed (3.7.1). Tests: `registry.test.mjs`, `manifest.test.mjs`.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.13.0.

## 2026-11-19 — selo-flow 3.12.0: --single-commit and SELO_SINGLE_COMMIT, the work committed once at the end

The person wanted a work's history as one commit without going through a worktree's squash: a build's stage commits, its review fixes and its `docs({name}): spec merged` are noise on the base branch, and a worktree's squash rewrote them anyway. Blueprint `.planning/blueprints/2026-11-19-single-commit.md`.

- **` --single-commit` on `build`, `fastlane` and `pilot`**, or the person's `SELO_SINGLE_COMMIT=on` as its default (`settings.mjs`: `singleCommit`); no off form. `pilot` passes it to every step, so its fresh subagents agree. Off or absent: today's behaviour.
- **With it** (`rules.md`, **One commit at the end**): nothing committed between stages; the stages, the review's fixes and the browser test run on uncommitted files; one commit at the end carries the whole work with the delta merged (the merged `specLine`, never `pending`), in step 3's squash format. A build's stage ticks its Progress line with the files it wrote or deleted, its review and browser-test fixes added (`- [x] Stage 1 — api · files: …`): on the base branch it is the only record that tells this work's dirty files from another session's; the one commit names them with the merged specs, the blueprint and the changelog. The review of such a work takes those files, uncommitted, and a clean one ticks `Review` without a commit. A page stub's bootstrap is folded in. The approvals do not change.
- **In a worktree**, no sync when the base branch has not moved (`merge-base --is-ancestor`): the one commit, then `landing.mjs add`. Base moved: the one commit first, then the usual sync, merge and squash: never a merge over uncommitted work, which a refused or aborted merge can lose.
- The cost, said in the cheatsheet: on the base branch the work's files stay dirty for the whole work, so another session touching them waits, then stops; a worktree suits it better. Under an autonomous `pilot`, a fastlane that commits under `SELO_MODE` `supervised` or `auto` is reviewed after its commit, so its review fixes stay a `fix({page}): review` commit (folded by the re-squash in a worktree). selo-feed is untouched: no shared script changed. Tests: `settings.test.mjs`.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.12.0.

## 2026-11-19 — selo-flow 3.11.0: one fresh subagent per stage under pilot, targeted tests, command output filtered

Measured on an autonomous run: the one implementer `pilot` gave a whole build chained its stages, the review fixes, the browser test and the merge in one context, which grew from 45k to 365k tokens over 351 calls; one stage's context held ~140k tokens of raw shell output, and the api suite (45-67 s) ran five times or more, once per stage and again at the end. Blueprint `.planning/blueprints/2026-11-19-lean-build.md`.

- **`pilot` spawns one fresh build subagent per Progress line** (`pilot`, **Blueprint lane**): each stage (`--stage N`), then `reviewer`, then `--review {findings}` (fixes, full suites, `Review` ticked), then `Browser test`, then `Spec merged` (in a worktree, the landing registered). Each is given only the blueprint and its line. The findings no longer go back with SendMessage to "the implementer that built the work": none is left. Under `pilot`, `build` runs the first unticked Progress line and stops after its commit (the last stage no longer runs steps 9 to 11 itself), and reads only five sections of `rules.md` (`build`, **Autonomous mode**). An interactive `build` still chains everything in the session.
- **Targeted tests while a stage iterates** (`build` step 6): build, lint of the stage's files, and the tests it touched. The full suites run once, at step 10.
- **A build, test or lint command's output never reaches an agent raw** (`rules.md`, **Subagents**; git and selo's own scripts stay readable, their output is needed): through `runner` where the Agent tool exists, else through the new `scripts/quiet.mjs {command…}`. It is stack-agnostic: `OK` or `FAILED`, the exit code, the summary and error lines with one line of context, capped at 60 with the summary kept, and the last 20 lines on a failure with nothing matched. It refuses `git push`, because an allowlist covering `node scripts/*` would let a wrapped push past the deny. `fastlane` keeps its own verify; only the output rule reaches it.
- No `templates/settings.json` entry for `quiet.mjs`: such an entry would auto-approve any command it wraps. An autonomous `pilot` already requires `node ${CLAUDE_PLUGIN_ROOT}/scripts/*`. Tests: `quiet.test.mjs`.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.11.0.

## 2026-11-18 — selo-flow 3.10.0: SELO_QUESTIONS `unforeseen` (« Imprévus »), between `none` and `business`

The person wanted a run that asks nothing at the start yet still stops on a business choice nobody foresaw: `none` settles that choice alone, `business` asks the grill first. `unforeseen` takes no grill (every question its recommended answer, as `none`), and a step that meets an unforeseen business choice stops, nothing committed for that step, and returns the question; `pilot` asks the person and runs the step again, as it does mid-run under `business`. The order is `none` < `unforeseen` < `business` < `all`; `business` is now said as `unforeseen` plus the upfront grill. `pilot` treats `unforeseen` as autonomous mode and runs no grill. A business question with no defensible answer, a Stop under `none`, is returned to `pilot` under `unforeseen` and `business` in every lane (blueprint, build, fastlane), so the two levels that ask mid-run ask it. `settings.mjs` accepts the value; `rules.md`, `pilot`, `grill`, `blueprint`, `build`, `fastlane`, the cheatsheet and the README name it.

## 2026-11-18 — selo-flow 3.9.2: every landing command names refs/heads/{baseBranch}

Review of 3.9.1: `rules.md` asked for `refs/heads/{baseBranch}` but its own commands (the sync, the conflicts' merge, `merge-tree`, `reset --soft`, `worktree add`) and `pilot` still wrote the bare name, which an agent copies. They now write `refs/heads/{baseBranch}`. The reason is stated as observed: an ambiguous name makes git warn and may pick the wrong ref, and `git worktree add` refuses it. The test's fixture now makes `main` really ambiguous (`refs/remotes/main/HEAD`).

## 2026-11-18 — selo-flow 3.9.1: the landing names the base branch refs/heads/{baseBranch}

The first end-to-end landing test, in selo-ops, failed at `landing.mjs add`: that repository has a remote called `main`, so `main...{branch}` was ambiguous and git refused it. `landing.mjs` now diffs `refs/heads/{base}...HEAD` (test added), and `rules.md` (worktree variant) names the base branch `refs/heads/{baseBranch}` in every git command of the landing.

## 2026-11-18 — selo-flow 3.9.0: a worktree squashes itself and queues its landing; a base-checkout session lands it

A worktree's work stopped "ready to land" with a block of step-4 commands for the person to copy into a session in the base checkout, and a git conflict at that point stopped and asked. Selo Ops wants to land worktrees through its dev agent, and a person running several worktrees wants conflicts handled like a developer would. Blueprint `.planning/blueprints/2026-11-18-landing-queue.md`.

- **The worktree session squashes its own branch** after the sync and the delta merged with the full suites: `git reset --soft {baseBranch}` (allowed there only, next to "never `--amend`"), one commit with the landing's message, then **`scripts/landing.mjs add`** registers it in `{git-common-dir}/selo/landings/{worktree}.json` (fields and statuses fixed for Selo Ops, which reads them). No landing question, no command block, no `Next:` line, whatever `SELO_MODE` says (`rules.md`, **Who lands**, steps 1 to 3; `build`, `fastlane`, `pilot`).
- **A session in the base checkout, given the worktree's name, lands it** (step 4): `landing`, the branch tip checked against the entry's `sha`, `git merge-tree` for a conflict, the entry's `files` clean in the checkout, then the landing shown and its yes, the squash, the commit `--only`, `landing.mjs remove` (the work is on the base branch, whatever the worktree's removal does), the worktree and branch removed. A failure runs `landing.mjs fail` with its reason and removes nothing. Checked first: a base-checkout session may run `git -C {main}/.claude/worktrees/{name} …` (status, merge, commit, `reset --soft`) under Claude Code's isolation; the reverse stays refused.
- **Conflicts** (**Conflicts**, replacing "a git conflict stops and asks" for the landing): resolved in the worktree, never on the shared checkout, both intents read, both behaviours kept when they can be, both changelog entries kept, the touched suites again, re-squashed and registered again (`add` keeps the entry's blueprint and changelog); technical choices alone whatever the mode, a business choice asked. The commit body lists them.
- **The landing's yes:** one started by Selo Ops' dev agent carries it in its request; one the person types follows `land` (`ask`: one yes; `auto`: none).
- `templates/settings.json` allows `node *scripts/landing.mjs*` (`setup update` deploys it); `templates/CLAUDE.md`, the cheatsheet, the READMEs and `CONTRIBUTING.md` say the new flow. Tests: `landing.test.mjs`.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session; `/selo-flow:setup update` for the permission. Version 3.9.0.

## 2026-11-18 — selo-flow 3.8.1: the review of mode-questions

The review of 3.8.0 found the fastlane's approvals still bypassed in two corners of the new split.

- **A page stub's bootstrap** in an autonomous fastlane on `baseBranch` under `SELO_MODE=manual` is no longer committed alone without a yes: its message comes first among the relayed ones, on the same yes (`rules.md`, **A spec written from code**; `fastlane`, **Autonomous mode**). Otherwise a « no » left it committed.
- **A fastlane with `--autonomous` in the person's own session** (the band's toggle), not a `pilot` subagent, asks its commit yes itself under `manual`; it stopped ready to commit with nobody to relay it.
- `fastlane` step 7 folds review fixes into the messages when it stopped ready to commit; `pilot`'s **Business questions** skip a blueprint given as input; the cheatsheet resumes with the run's `--questions` value; `settings.test.mjs` covers an emptied key.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.8.1.

## 2026-11-18 — selo-flow 3.8.0: SELO_MODE and SELO_QUESTIONS replace SELO_COMMIT, SELO_PILOT and SELO_LAND

Three settings mixed two axes: `SELO_PILOT=auto` made `pilot` autonomous and, through it, skipped the fastlane's commit yes, so a person who wanted no questions but kept validating commits had no setting for it, and one who wanted the business questions only had none either. Blueprint `.planning/blueprints/2026-11-18-mode-questions.md`.

- **`SELO_MODE`**, the approvals: `manual` (default) asks a fastlane's commit yes on `baseBranch` and a landing's yes; `supervised` commits without asking, the landing asks; `auto` asks neither. The blueprint's commit and a build's stage commits stay yes-free.
- **`SELO_QUESTIONS`**, the questions: `none` | `business` | `all` (default), the default of the run option **`--questions none|business|all`** on `pilot`, `blueprint`, `grill`, `build`, `fastlane`. `none` is the old autonomous mode; `business`: the grill asks the business questions at the start (`pilot` runs it with the person), then each step runs as autonomous and stops only on an unforeseen business choice, nothing committed, `pilot` asking and running the step again. `--autonomous` stays accepted as `--questions none`; skills and `Next:` lines write `--questions`.
- **The axes are independent:** `--questions none` under `manual` still asks the fastlane's commit yes; under `pilot` the subagent stops ready to commit and the orchestrator shows the messages and commits on the yes, the relay a landing uses.
- **`settings.mjs`** prints `{ routing, mode, questions, commit, land }` (`commit`, `land` derived from `mode`; `pilot` dropped). For one version, with no new key: `SELO_LAND=auto` → `auto`, else `SELO_COMMIT=auto` → `supervised`; `SELO_PILOT=auto` → `none`.
- **Per project:** the same `env` block in `{project}/.claude/settings.local.json`, with Claude Code's precedence and its limits, said in the cheatsheet.
- Also ships the model hook's deny (the entry below), committed without its bump.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session; rename the keys of your `env` block (the old ones are read for this version only). Version 3.8.0.

## 2026-11-18 — the model hook denies instead of rewriting

In auto mode the classifier refused the first Agent call of selo-ops session 5c44343f (explorer, reviewer): « a hook changed this call's input after auto mode reviewed it ». `agent-model.mjs` no longer prints `updatedInput`: a call whose `model` differs from its role's, or names none, is denied with the expected model in the reason; a call already on its model passes untouched. The skills keep passing the role's model, so the deny is the exception. Tests: model already right (no output), model missing (deny naming the model).

## 2026-11-18 — selo-flow 3.7.2: a landing lifts a stale worktree lock before removing the worktree

Claude Code locks the worktrees it creates (`claude session {name} (pid N)`) and leaves the lock when its session ends without unlocking. selo-ops' landing session a47d1d2c then failed step 4: `fatal: cannot remove a locked working tree, lock reason: claude session agent-row-controls (pid 7244)`, pid 7244 dead, its session 950d2b5f ended; the worktree stayed.

- **`scripts/worktree-unlock.mjs`** (new): run from the main checkout on the worktree's path, it runs `git worktree unlock` only when the lock's reason is exactly Claude Code's, its pid has ended, no live Claude session has its working directory in the worktree (`~/.claude/sessions/`; unreadable: kept), and no selo-feed export entry rooted there is still open. A hand lock, a live or an unproven one stays.
- **Step 4** (`rules.md`, **Where commits go**) runs it before `git worktree remove`: lifting a stale lock is not forcing; never `--force`, a refused remove is said and keeps both. `pilot`'s **Worktree landing** lists it among step 4's commands.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.7.2.

## 2026-11-18 — selo-flow 3.7.1: the landing's files computed after the review's fixes

In an autonomous fastlane in a worktree, the subagent stops ready to land before `pilot` reviews its commits; a review fix may then add a file. Pasting the file list of that first report into step 4's `commit --only -- {files}` would leave the new file staged in the base checkout, out of the squashed commit.

- **`pilot`, Worktree landing**: the orchestrator computes `{files}` itself in the worktree, after the run's last commit (`git diff --name-only --no-renames {baseBranch}...{branch}`).
- **Who lands**: the session in the base checkout runs step 4 as written and computes `{files}` again; the list it was given is the expected one.
- Wording: a forced ` --fastlane` wins over the UX-novelty stop, ` --blueprint` keeps it; the recap line's example no longer names a landing as a build's question; `pilot` says a fix may span several pages, as `rules.md` does.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.7.1.

## 2026-11-18 — selo-flow 3.7.0: a landing removes its worktree, and is run from the base checkout

The usage review of 2026-11-17 (selo-ops, `.planning/reference/usage-review-2026-11-17.md`): 21 worktrees stayed on disk, all clean, all landed on main, and git called them unmerged because the landing squashes. The rules left their removal to the person or the desktop app, which does not do it. And a session running inside a worktree cannot run git on the base checkout: Claude Code's isolation refuses `git -C {checkout}`. Its landing question could never be acted on there: 8 landings took a dedicated session started in the base checkout, while the worktree session stayed « awaiting answer ».

- **Who lands** (`rules.md`, **Where commits go**): the session that worked in the worktree runs the sync, the delta merge and the landing's recap, then stops ready to land, with step 4's exact commands in a code block and the done footer (`· not merged`). It asks no landing question. A session started in the base checkout runs step 4 on the person's yes (at once with `SELO_LAND=auto`).
- **Step 4** then removes the worktree and its branch once the squashed commit succeeded: `git worktree remove`, then `git branch -D`. Never `--force`: a refused remove is said and keeps both.
- `build`, `fastlane`, `pilot` (description, **Worktree landing**, **Report**, **Rules**), `rules.md` (**Autonomous mode**) and the cheatsheet say it.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.7.0.

## 2026-11-18 — selo-flow 3.6.0: an autonomous UX novelty stops at its blueprint

The usage review of 2026-11-17 (selo-ops, `.planning/reference/usage-review-2026-11-17.md`): about 8 % of a week's output went to work built then undone the same day, a UX feature whose product choices an autonomous run had taken alone (a « Vérificateur » worker, then 43 worker sessions, removed with two migrations; « Analyser le bug » replaced by « Faire un retour »). The grill ran in autonomous mode, every question on its recommended answer, and the build followed at once.

- **`pilot --autonomous`**, **Lane choice**: a new screen, view or interaction with product choices left open, when the request states no decisions and gives no validated mockup, takes the blueprint lane whatever its size and stops once the blueprint is committed, as ` --until-blueprint`. The report lists the Business decisions the grill took; `/selo-flow:pilot {blueprint} --autonomous` builds it once the person checked them.
- `rules.md` (**Autonomous mode**), `pilot`'s description and the cheatsheet say it.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.6.0.

## 2026-11-18 — selo-flow 3.5.0: one implementer to the end, a browser test sized to the change

The usage review of 2026-11-17 (selo-ops, `.planning/reference/usage-review-2026-11-17.md`): in an autonomous blueprint, the implementer stood for 60 % of the output and 80 % of the cache read. It ran twice: the build, the reviewer, then a fresh build with ` --review` that reloaded the whole context (one session: 92k then 86k output). The browser test, from its first call on, weighed about 16 % of the lane's output and 33 % of its cache read: 543 browser calls over 23 sessions, many for a change of a few lines.

- **`pilot`**: a review's findings go back to the implementer that built the work, with SendMessage, as the mockup step already does: `--review {findings}` to the build, `fix findings …` to the fastlane. A fresh subagent only when SendMessage is missing.
- **`build`** step 9 and **`fastlane`** step 7 say so: the subagent goes on with its context.
- **The browser test is proportionate** (`rules.md`, **Three lanes**): none when the work changed no front file; one scenario and a screenshot for a small UI change (one view, about 50 lines of front code); the scenarios the change needs otherwise. At most two rounds of fixes, then what fails is reported. A review's fix pass runs it again only when its fixes changed a front. `build` step 11 and `fastlane` step 9 point to it.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.5.0.

## 2026-11-18 — selo-flow 3.4.0: the lane goes by size, and no explorer when the lane is known

The usage review of 2026-11-17 (selo-ops, `.planning/reference/usage-review-2026-11-17.md`, 194 sessions over a week): 12 of the 23 autonomous blueprints carried 230 lines of code or less (one of them 10 lines, one a fix), at about twice the output and the time of a fastlane of the same size, sent there by the rule « a new business rule is a blueprint ». The lane-choice explorer ran on every `pilot` request, 5 to 12 % of each lane's output, even when an orchestrator had already written a detailed request with its decisions.

- **Three lanes**: the fastlane takes a fix, or a change on one page, a new BR of that page included, with its spec delta; the blueprint stays for a new page, a new entity, a change across several pages, or a change estimated beyond about 300 lines of code (application code only: tests, specs and generated files left out). The size is estimated at the lane choice; a fastlane never stops on it, nor on a new BR of its own page.
- **`pilot`'s lane choice**: no explorer when ` --fastlane`, ` --blueprint` or ` --until-blueprint` gives the lane, nor when the request carries its decisions (an orchestrator's): the orchestrator places it from the request and the specs it names.
- `rules.md`, `pilot`, `fastlane`, `blueprint`'s description, the cheatsheet and the project `CLAUDE.md` template say it.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.4.0.

## 2026-11-17 — selo-flow 3.3.0: the fastlane takes a page across its components

The person (2026-11-17) found the blueprint lane slow on small changes. On selo-ops that day, 52 autonomous `pilot` runs: the fastlane took about 12 minutes (median), the blueprint lane about 25 (5 for the blueprint, 20 for the build); with one code commit each, 9 against 29. The blueprint lane's fixed cost (the blueprint's subagent and commit, a fresh subagent per stage, the spec merge) went to small changes: a pin, a name, a badge, a fix, sent there because they touched the api and the web of one page, or changed an existing business rule.

- **The fastlane** now takes a change on one page across every component behind it (an api and its front together), its domain sheets included, and a change to an existing FR or BR. It already chained several components, one commit each.
- **The blueprint** stays for a new page, a new entity, a new business rule, or several pages. A fastlane that meets one still stops before its commit.
- `rules.md` (**Three lanes**), `pilot` (both lane choices), `fastlane`'s description, the cheatsheet and the project `CLAUDE.md` template say it.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.3.0.

## 2026-11-17 — selo-flow 3.2.0: one request, one session, the work on the base branch

The person (2026-11-17) wanted one session per subject: it calls each step (a mockup, a blueprint from it, the build, a fastlane) as a sub-session, chains them, and ends with the work on the base branch, with no commit to approve and no review to do. `pilot --autonomous` already was that orchestrator, but only Selo Ops' new-session page could turn it on, a mockup had to be drawn and validated in another run, and a worktree's landing always asked its yes.

- **`SELO_PILOT=auto`**, a setting of the person (`settings.mjs`: `pilot`): every `pilot` run is autonomous, typed or routed by `SELO_ROUTING=on`; `pilot` reads it when its prompt has no ` --autonomous`. The person still never types the suffix. The questions once: the lane's own command.
- **` --mockup` alone on `pilot`** (its **Mockup step**): the mockup is drawn first, then built once validated, in the same session. Interactive: the `mockup` skill here, then the lane. Autonomous: a subagent draws it with the new ` --relay` of `mockup` (no question, nothing shown, a report); the orchestrator shows the file, asks `Autre chose, ou on valide ?`, and carries the person's changes and validation to the same subagent. The mockup's loop is the one place an autonomous run asks: a drawing needs the person's eye. The lane hook's note says to add ` --mockup` when the person asks to see the change first.
- **`SELO_LAND=auto`**, a setting of the person (`settings.mjs`: `land`): a worktree's landing is squashed on `baseBranch` without its yes, in `build`, `fastlane` and `pilot`, and shown once made. The landing's stops stay (a conflict, a dirty file in the main checkout, a refused squash, a red suite). The hard rule "silence is not approval" names the person's settings as standing yeses.
- **Unchanged:** off by default, all of it; an interactive `pilot` still stops at the blueprint's commit; iterate never runs in autonomous mode; never push.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.2.0.

## 2026-10-28 — selo-flow 3.1.0: writing code, the lazy way

The person (2026-10-28) wanted the code written leaner, for the tokens spent as much as for the code kept, and weighed the ponytail plugin (DietrichGebert/ponytail) for every selo project. Its hooks inject its rules into every session and every subagent (the reviewer and the runner too), and its rules ask for one small test where selo writes the tests first: its principles are kept, not the plugin.

- **The rules' new Writing code section** holds how `fastlane` and `build` write application code: only what is asked, reuse before writing (the project, the framework, the standard library, an installed package, then new code), the smallest change that works (no abstraction for one use, no option nobody sets), never cut validation, checks or tests to write less, and a deliberate shortcut recorded as a Technical default (and in `.planning/technical-debt.md` when it is debt). The two skills carried their own copy of the first two lines; they now point to the section.
- **The reviewer's Simplicity check** (tag `simplicity`): code the work does not need, an abstraction for one use, new code where the project or the standard library already does it, a dependency or a shortcut recorded nowhere. Before, nothing checked it.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version 3.1.0.

## 2026-10-27 — selo-flow 3.0.0: selo is selo-flow

The person (2026-10-27): three pieces carried two names. The workflow plugin was `selo`, its ops export plugin `selo-ops`, and the dashboard beside this repository, which reads that export, was `selo-ops` too. Each piece now has its own name with the `selo-` prefix: `selo-flow` (the workflow), `selo-feed` (the export), `selo-ops` (the dashboard).

- **The plugin is `selo-flow`** (folder `plugins/selo-flow/`, install `selo-flow@selo`). The marketplace stays `selo`. The prompts are `/selo-flow:{skill}` and the agents `selo-flow:reviewer` and `selo-flow:runner`; the model hook (`agent-model.mjs`), the lane hook and the launcher (`selo-run.mjs`, which looks up `selo-flow@selo` in the installed plugins) follow.
- **Unchanged:** the manifest `selo.yaml` and its `selo:` key, the `SELO_*` settings, `~/.claude/selo/`, the tags `<!-- selo:begin/end -->`, the mockup mark `selo:mockup`, and selo as the workflow's name in prose.
- **`setup update` moves a 2.x project:** `selo@selo` becomes `selo-flow@selo` in its settings, its launcher is rewritten, and its instruction files get `/selo:{skill}` → `/selo-flow:{skill}`, `selo:reviewer`/`selo:runner` → `selo-flow:…`, `selo@selo`/`selo-ops@selo` → `selo-flow@selo`/`selo-feed@selo`. A 1.0 project's `/selo-flow:{skill}` prompts are right again.

Projects: `claude plugin install selo-flow@selo --scope project`, `claude plugin uninstall selo@selo --scope project`, a new session, `/selo-flow:setup update`, then a new session again. Version 3.0.0.

## 2026-10-27 — selo 2.16.0: ` --worktree`, and the worktree follows the work

The person (2026-10-27): a worktree was a state selo found (the branch of the session), never a choice a command could make; a command should run in a new worktree, in an existing one, or where the session is when nothing is said. And a mockup drawn in a worktree gave a `Next:` line that `pilot`, typed in another session, could not follow: the file was uncommitted in a checkout it did not see.

- **` --worktree [{name}]`** (the rules' **Choosing the checkout**) on every skill that works on the checkout: `pilot`, `fastlane`, `blueprint`, `build`, `mockup`, `review`, `try`, `run`. Absent: today's behaviour. Alone (the five that have a request or a blueprint to name it from): a new worktree named like a blueprint. With a name: the existing worktree of that name (its folder's last segment, or its branch), created under it when none exists; `review`, `try` and `run` take a name only. Read before any other check of the prompt (a mockup's or a blueprint's existence is looked for in the worktree, not where the prompt was typed: that was the stop the option is for). Entered with the session's worktree tool when it has one (its `name` or `path`), else `git worktree add {main}/.claude/worktrees/{name}` (under the main checkout, never nested) and the session's change-directory tool, else a stop that says where to open a session; the session stays there. The uncommitted files of the work (a mockup, a bootstrap) are copied there first; the lane then runs in the worktree variant and says so in one line, `Worktree {name} · branch {branch} · slot {n}`.
- **A worktree's slot** is the last one its runs took (`manifest.mjs` gives it; the slot file whose `root` it is tells slot 0 from none, as Selo Ops already reads it); `no slot yet` before its first run, or once another root took that slot; the next run may move it. Named in that line and in the `Next:` summaries, as the person asked, so a person reading the footer knows on which ports that worktree's copy answers.
- **The worktree follows the work:** a step that ends in a worktree writes ` --worktree {name}` into its `Next:` lines, before ` --autonomous`, and names the worktree and its slot in their summary (the rules' **The next steps**); a step on the base branch writes neither. The lanes' "missing mockup / missing blueprint" stops name the worktrees that hold the file.
- **A validated mockup drawn in a worktree is committed on its branch at once** (`docs({page}): mockup — {name}`, `Spec: none (mockup)`), without a question, as every commit of the worktree variant: a session that enters the worktree finds it, and the landing's squash carries it (folded into the one commit like a bootstrap). On the base branch nothing changes: uncommitted, committed by the lane with its work.
- `fastlane --iterate`'s **Where** question is not asked when the prompt carries ` --worktree`. `pilot --autonomous` enters the worktree before its first step, so every subagent starts there.
- The cheat sheet gets a **Worktrees** section. A fresh-context audit of the whole flow after the change fixed its first draft: the worktree entered before the "missing mockup" check, `review` added to the skills, a name required for `review`, `try` and `run`, the `Next:` lines of `pilot --autonomous` and of a fastlane after its landing.
- Not done here, selo-ops: its `next` entries do not carry the run's root (Selo Ops knows the run's `root` and `branch`, and the prompt now carries the name); its new-session page lists the uncommitted validated mockups only, so a worktree's committed mockup is reached through its `Next:` line, not the board; `parsePrompt` resolves a blueprint path against the session's root, so `/selo:pilot {blueprint} --worktree {name}` typed elsewhere reads no Progress until selo-ops learns the option.

## 2026-10-27 — selo 2.15.0: a status line on every turn

The person (2026-10-27): could each turn and each session end with a recap of what is going on? The done footer gave one, but only when the job was done: a turn that stopped on a question, a commit to approve or a failure said nothing of where the job stood, and nothing summed up a session.

- **The status line** (the rules' **End of turn**): every turn without the footer gives `Status: {one line}`, what is done and what is left or blocks, right before its question or its commit's code block so they stay the last text, else as its last line. The iterate loop of `fastlane` and the loop of `mockup` give it above their question.
- **The session's recap** is not written by the agent: selo-ops 2.13.0 builds it from these lines and the footers' recaps, at each `Stop` and at `SessionEnd`. No hook forces a recap out of the model: that would cost a turn each time.

## 2026-10-27 — selo 2.14.0: one next step, `pilot`

The person (2026-10-27), on a validated mockup whose footer gave two `Next:` lines, `/selo:fastlane … --mockup {file}` and "Or through a blueprint": why not `pilot`, which picks the lane itself? Two lines made the person pick a lane selo already knows how to pick, and their summaries were copied in English from the skill's example whatever `language.chat` said.

- **One `Next:` line, `/selo:pilot {request | blueprint}`**, when the next step builds a request or a blueprint (the rules' **The next steps**): pilot says the lane and runs it with its own questions, and moves to the blueprint lane when a fastlane meets a new entity or rule, where a fastlane typed alone stops.
- **` --autonomous` follows the step that just ended**: added when it ran autonomous, never otherwise. A mockup is drawn with the person, so its line never carries it.
- `mockup` (step 6), `blueprint` (step 7: `/selo:pilot {blueprint}`, which resumes it at its Progress), `pilot`'s blueprint lane and the cheat sheet follow; the examples' summaries are placeholders in `language.chat`. `build --stage N` still gives `/selo:build {file}` for the next stage.

## 2026-10-27 — selo 2.13.0: the project's changelog, `.planning/changelog.md`

The person (2026-10-27): a project had no history of its updates that a person can read; the specs say what the app does today, git says what each commit did, nothing says briefly what each feature brought. Wanted: a short recap per feature, stored with `.planning/`.

- **`.planning/changelog.md`**, from `templates/changelog.md`: one entry per piece of work that reaches the base branch, never one per commit (a blueprint has several stage commits; one entry per stage would be noise). `- {Added|Changed|Fixed} — {one or two sentences from the user's side}` under today's `## {YYYY-MM-DD}`, newest first, a link to the blueprint for a blueprint's work. A `feat`, a `fix` or a change the user sees gets one; a refactor, tests, tooling or docs none.
- **No commit of its own:** the work's last commit carries it (a build's `spec merged`, a fastlane's last component commit, so the landing's squash too), and the yes that covers that commit covers it. Under `.planning/` rather than at the root, as the person chose: beside the specs and blueprints it links to.
- **Two worktrees landing the same day** add their entry at the same place: a sync conflict on `changelog.md` alone is resolved without a question, both entries kept, the landing work's first.
- **The done footer** gets a `Changelog: {entry}` line after its commits, for Selo Ops (selo-ops 2.12.0 reads it into `recap.changelogEntry`).
- The rules (**The changelog**, **End of turn**, the landing), `build`, `fastlane`, `setup` (the file written, added by `setup update`, never filled from the git history), the project templates (`CLAUDE.md`, `rules/planning.md`) and the cheat sheet follow. A project picks it up with `/selo:setup update`.

## 2026-10-27 — selo 2.12.0: options as `--{name}`, subcommands as words

The person (2026-10-27): with the hints of 2.11.0 in view, why an em dash rather than a plain dash, and arguments "as /doctor does". The em dash came from prompts Selo Ops writes, never typed by hand; it is hard to type, and the options at the end of the prompt needed a mark that a request's own text would not carry.

- **Options**: `--{name}` at the end of the prompt (`--autonomous`, `--fastlane`, `--no-browser`, `--until-blueprint`, `--mockup {file}`, `--stage N`, `--iterate`, `--review {findings}`): the form of every CLI, easy to type, and `--` is rare in a sentence, so the request stays apart. A two-word name takes a hyphen. The old ` — {name}` is read the same, so Selo Ops' prompts and older sessions still work; the skills write `--{name}`. The rules' new **Arguments** says it once.
- **Subcommands**: plain words after the command, as `/doctor` does and as `setup` and `review` already did. `run` follows: `/selo:run web demo`, `/selo:run stop`.
- **`pilot`'s hint on one line**: the six options wrapped onto a second line. It keeps the target and the options most used, `--autonomous` first, and ends with `…`; the others stay in its description.
- The skills, the rules, the cheat sheet, the manifest doc and the stack templates' `/selo:run … demo` follow. A project picks the templates up with `/selo:setup update`.

## 2026-10-27 — selo 2.11.0: every skill shows its arguments

The person (2026-10-27): typing `/selo:pilot` showed no hint of ` — autonomous`, where a built-in command such as `/doctor` shows its arguments after the name. No skill carried an `argument-hint`, so the options lived only in the descriptions.

- **`argument-hint` on every skill**: its request or target and its ` — ` options, in the order the skill reads them, shown by Claude Code after the command's name. A new option of a skill updates its hint in the same change.

## 2026-10-27 — selo 2.10.0: SQL Server, an option of the `angular-dotnet` pack

The person (2026-10-27): a project on `angular-dotnet` should be able to use SQL Server instead of SQLite, on the SQL Server instance installed on the developer's Windows machine, with Windows authentication. 2.9.0 chose SQLite so every test runs in process with no server; a project whose production runs on SQL Server had to swap the provider and regenerate the migrations itself.

- **Pack options.** A pack may offer a choice inside its stack: a `## Options` section (each option, its values, its default, how a component's `CLAUDE.md` shows the value taken) and, per non-default value, a folder `options/{option}/{value}/` holding only the files it replaces, at the pack's paths. One pack, not a copy: the variant can differ only in those files. `setup` asks the options with the placeholders (round 2, item 8) and lays the folder over the pack wherever it reads a pack file (full setup, `setup stack`, `setup update`); the option is read back from the component's `CLAUDE.md`, not written to the manifest. `tests/stacks.test.mjs` checks that every file of an option replaces one of its pack and that the README documents it.
- **`angular-dotnet`, `database: sqlserver`** (default `sqlite`): the SqlServer provider, the connection strings on `{{sql_server}}` (new placeholder, `localhost` recommended) with `Trusted_Connection`. The dev server's database `{{namespace}}`, the demo's `{{namespace}}_Demo`, dropped and seeded again at each start (it holds its seed alone, as the in-memory one did); a slot n > 0 suffixes both with `_Slot{n}`, since two worktrees' runs share one instance and two demos would otherwise drop each other's database. Each test class creates `{{namespace}}_Test_{guid}`, empties its tables before each test (constraints off, `DELETE`, checked again) and drops it at the end: the tests stay inside `test`. `Microsoft.Data.SqlClient` pulls a `System.Security.Cryptography.Pkcs` with known vulnerabilities and warnings are errors, so the option pins 10.0.14 transitively. Proved green from a filled copy on a local instance: build, tests (a reset across a foreign key included), lint, handoff, the demo on slot 2 started twice, no database left behind.
- The api template's SQL Server copy, the pack's `README.md` (Options, database, tests, placeholders), `ef-migrations` (engine-neutral, with SQL Server's review points) and `stacks/README.md` follow.

## 2026-10-26 — selo 2.9.0: the `angular-dotnet` stack pack

The person (2026-10-26): a second stack, Angular and .NET with a single front office, based on a production Angular/.NET project (its back office for the front, its Clean Architecture for the API), made simpler. `react-express` was the only pack, so an Angular/.NET project got no template, no skeleton and no stack skills from `setup`.

- **`stacks/angular-dotnet/`**: the two component templates, the three skills (`ef-migrations`, `openapi-client`, `write-api-tests`), the `gitignore` lines and both skeletons, each proved green from a filled copy (build, tests, lint, handoff, prepare, dev and demo on their ports, the proxy, a skin's fonts).
- **Simpler than its source, on the person's choices:** four projects (`Domain` ← `Application` ← `Infrastructure` / `Api`) but Minimal APIs with the use case's nested `Handler` injected into its endpoint, no mediator library and no repository; FluentValidation behind one endpoint filter; SQLite instead of SQL Server, so the endpoint tests run in process (`WebApplicationFactory`, in-memory SQLite) inside `test` at every stage, with no Docker, as PGlite does for `react-express`. One front, not an Nx workspace.
- **The skins hold:** the shared components port `skins/recipes.css` as standalone Angular components (attribute selectors on the native elements, so Signal Forms binds them), and Tailwind's colors, radii, fonts and shadows are mapped to the skin's tokens with its default palette off: a literal color cannot reach a feature through a utility class. Fonts through a `fonts.css` that `setup` writes from the pack's font table.
- **Ports:** `ng serve` reads neither `PORT` nor `API_URL`, so `serve.mjs` starts it on the slot's port and `proxy.conf.mjs` reads `API_URL`; the API listens on `PORT` from its configuration. The demo builds in `Release`: a dev API running on the same worktree locks `bin/Debug`, and `try`'s demo, rebuilt there after a stage, failed on the locked files. `run.mjs`'s tree kill stops `dotnet run` and `serve.mjs` with their children. The OpenAPI document is generated at build time (`Microsoft.Extensions.ApiDescription.Server`), skipping the migrations when the host is the document generator.
- `stacks/README.md` lists the pack.

## 2026-10-26 — selo 2.8.0: the models, the person's setting

The person (2026-10-26): the models should be a setting of the person, a preset by default that their own file overrides, as `SELO_ROUTING` and `SELO_COMMIT` already are. Same case as routing in 2.6.0: two people on one repository pick their own models, and a choice written in `selo.yaml` was imposed on everyone who opened it.

- **`SELO_MODELS` and `SELO_MODEL_{ROLE}`** in the `env` block of `~/.claude/settings.json`: the preset (`standard` when absent, or `lean`) and one role's model (`SELO_MODEL_REVIEWER: fable`), the other roles keeping the preset. An empty value is unset; an unknown preset reads as `standard` with a warning, never an error: a typo in the person's file must not break every project, nor silence the model hook.
- **`manifest.mjs` resolves them**, `readManifest(dir, { env })`: the resolved manifest keeps its `models`, so the skills, the model hook and the ops export read them where they did. Resolved there and not in `settings.mjs`, because selo-ops carries a byte copy of `manifest.mjs` and no `settings.mjs`. The `models` key of `selo.yaml` is removed: an unknown key, warned. `agent-model.mjs` takes the `env` too (its tests inject it, so the person's own settings never leak into them).
- **`setup`** no longer asks the models, and `/selo:setup models` is gone: setup never writes `~/.claude`. `templates/settings.json` drops `CLAUDE_CODE_SUBAGENT_MODEL`: a project's `env` overrides the person's, so a runner model written per project would have blocked theirs; the skills pass every role's model, so it only reached unlisted agents. `setup update` removes the `models` key and that env entry, and gives the roles the old key set apart from `standard` as the person's env lines.
- `samples/todo-app` and `examples/two-components` lose their `models`. `docs/manifest.md` ("Models"), `reference/rules.md` (**Subagents**), the cheatsheet ("Your settings"), the README and `templates/CLAUDE.md` follow. `selo-ops` 2.10.0 carries the copy.

## 2026-10-26 — selo 2.7.0: a validated mockup, marked in its file and built by `/selo:pilot`

Selo Ops' new « Nouvelle session » window offers to resume a validated mockup: « Je reste là » runs `/selo:pilot {request} — mockup {file}`, « Je m'absente » the same with ` — autonomous`. Two gaps: a validated mockup, left uncommitted, looked like one still being iterated, so no tool could list it; and `pilot` took no mockup, only `fastlane` and `blueprint` did.

- **The validated mark.** On the person's validation, `mockup` step 6 writes `<meta name="selo:mockup" content="validated">` right after the file's `<title>`, never before; step 3 now opens `<head>` with the charset, the viewport and the `<title>`, before the inlined CSS, so the mark sits in the first 8 KB, where a reader stops. `revise {file}` (step 5) removes it while the mockup is iterated again; the next validation writes it back. `reference/rules.md` (**Mockup first**) states the contract once: an uncommitted file under `.planning/mockups/` with the mark is validated, waiting to be built. Selo Ops lists those.
- **`/selo:pilot {request} — mockup {file} [— autonomous]`.** `pilot` passes the mockup to the lane it picks: the fastlane builds to it and compares; the blueprint cites it under `## Mockup` and its build compares in the browser test, as before. In autonomous mode the mockup is already validated: no question about it; a missing file or one without the mark stops before the first step. Interactive, an unmarked file stops too, with `/selo:mockup revise {file}`: building a drawing still being iterated is the mistake the mark exists to prevent. The fastlane's switch to the blueprint keeps the mockup.
- `fastlane` and `blueprint` say their options combine (`pilot` sends ` — mockup {file} — autonomous`). `reference/rules.md` (**Three lanes**, **Mockup first**, **Autonomous mode**: drawing needs the person, building a validated mockup does not), the cheatsheet and the README follow.

## 2026-10-25 — selo 2.6.0: `/selo:pilot`, routing and commit as the person's settings

The proposal is `docs/revamp-2.6.0/proposal.md` (session « Routing et autopilote », 2026-10-24; decided 2026-10-25). Two questions decide how a request runs: who picks the lane, who validates. `routing: auto` was an autopilot cut down to the fastlane, on a sentence nobody typed as a command, and on `baseBranch` it ended in commits with no yes; Selo Ops' new-session page needs one command per case, not a config value read at session start.

- **`/selo:pilot {request | blueprint}` replaces `/selo:autopilot`.** Without a suffix, selo picks the lane: the session places the request itself (no `Explore` subagent: the lane reads the same files right after), says the lane and its prompt in one line, then calls the lane's skill through the Skill tool and follows it, with its own questions and yeses; typing `/selo:pilot` is the yes on the lane. The blueprint lane stops at the blueprint's commit, as `/selo:blueprint` does. With ` — autonomous` it is the old autopilot, step for step. The skill folder is renamed; no alias (no real project yet): `/selo:autopilot` is an unknown command.
- **Routing is the person's setting**, not the project's: two people on one repository may type differently. `SELO_ROUTING=on` in the `env` block of `~/.claude/settings.json`: the lane hook's one note sends a new change request to `pilot`. No `suggest`: `pilot` says the lane before it starts, and the lane has its own yeses. The `routing` key of `selo.yaml` is removed: an unknown key again, warned. `selo-ops` carries the copy of `manifest.mjs`.
- **A fastlane on `baseBranch` commits on one yes**, its messages in code blocks, as iterate and the blueprint already did (the person: every commit is validated). `SELO_COMMIT=auto`, the person's setting too, keeps 2.5.0's behaviour. Global, not per flow: the fastlane's is the only commit yes an interactive run asks on `baseBranch`. A worktree and autonomous mode are unchanged.
- **`scripts/settings.mjs`**, new: prints `{ routing, commit }` from the environment, so the hook and the fastlane read one place; `templates/settings.json` allows it, so the fastlane's step 11 asks no permission (a departure from the proposal's « templates: nothing », which was about the settings' values).
- `reference/rules.md` (**Three lanes**, **Routing a free request**, **Where commits go**, **Autonomous mode**), `docs/manifest.md` (its "Routing" section goes, with its warning), the cheatsheet ("Pilot", "Your settings": both switches together are the old `routing: auto`), the READMEs, `templates/CLAUDE.md` and the lane skills (« from `pilot` ») follow.

## 2026-10-24 — selo 2.5.0: a free request routed to its lane

The person (2026-10-24): a free sentence asking for a small change should go to the fastlane on its own, or at least be offered the right lane, on a switch set once per project. The rules already said a free change request is a fastlane, but nothing read them on a free prompt: the session just did the change, off any lane.

- **`routing` in `selo.yaml`:** `off` (default: nothing changes for an existing project), `suggest` or `auto`. Any other value is a warning and reads as `off`.
- **The lane hook**, `scripts/lane-hint.mjs` on `UserPromptSubmit`: on a prompt that is not a slash command (leading harness blocks stripped, as selo-ops reads them), it adds a short note. `suggest`: name the lane and its exact prompt, wait for the yes. `auto`: a fastlane-sized change runs the `fastlane` skill at once; a blueprint is proposed, never started. A hook cannot start a skill, so the session does. The note tells the session to skip a continuation (a skill running, an iterate or mockup loop), an answer, a question: the hook cannot see the session's state, and a lane pushed on « on valide » would break a loop.
- `manifest.mjs` returns `routing`; `selo-ops` 2.7.1 carries the copy. `reference/rules.md` (**Three lanes**), `docs/manifest.md` ("Routing", with the risk of `auto` on `baseBranch`: a fastlane commits there without a question), the cheatsheet and the README follow.

## 2026-10-24 — selo 2.4.2: the mockup skill, after its first run

The first `/selo:mockup` (`samples/todo-app`, a list grouped by due date, brutalist skin) worked as written, with three gaps: the looks the application adds beyond `recipes.css` (a pinned row's border, a subtle button, a danger badge) had to be ported from the component's own styles without the skill saying so; the Artifact wants a `<title>`, the viewport meta and its own dark-theme selector, which the "self-contained" rule did not mention; and the desktop app's next-step box left open where the closing question goes. The skill now says each: copy those looks from the component's styles with their token names; the Artifact's frame may be added, never a restyle; the bare line stays in the text, a box may repeat it.

## 2026-10-24 — selo 2.4.1: setup update copies the skin's tokens again

`samples/todo-app`, updated from 1.0 to 2.2.0, still had the 1.0 header in `web/src/shared/ui/theme/skin.css` (« the selo-flow plugin », `/selo-flow:init skin`): `setup update` rewrote the plugin's own files but not the skin's tokens, which are the plugin's copy too (never edited, overridden in `overrides.css`). Step 2 of its routine now copies each front's tokens file again from `skins/{skin}/tokens.css`, so a skin's new values reach the project with its header.

## 2026-10-24 — selo 2.4.0: mockup first, and the iterate mode of the fastlane

Two ideas of the person (2026-10-24): see a change before it is coded, and try changes one by one on the running app without a commit at each one. Both need the person; neither runs under autopilot.

- **`/selo:mockup {request}`**, a new skill: one static, self-contained HTML file under `.planning/mockups/`, drawn with the front's skin (its `tokens.css`, `recipes.css` and the component's `overrides.css` inlined, so it renders alike in the browser pane, as an Artifact or opened alone), one plate per state and width, iterated with targeted edits until the person validates it; the HTML is the mockup, no PNG: `try` screenshots its plates itself. Shown as an Artifact when the session can publish one (visible from the phone), else in the browser pane. Never code, never a spec, never a commit: `build` and `try` already compared a page with a blueprint's `## Mockup`, so the lane that builds the change takes ` — mockup {file}` (`fastlane` and `blueprint`), commits the file with its work, and its browser test compares the page with it (`try` step 6 now screenshots an HTML mockup's plates).
- **`/selo:fastlane {request} — iterate`**, a mode, not a lane: a fastlane's steps 1 to 6 already were the work, so the loop reuses them and defers the end. On the base branch it asks first whether to move to a worktree (uncommitted files held for long make the other sessions of the shared checkout wait). The app runs on the slot (dev servers, which reload); each turn applies one change, built, with no test, lint, review or commit, and its last line is the bare question `Autre chose, ou on valide ?` (a last line ending with `?` is what Selo Ops reads as a question; closing guillemets would hide it), never a footer. On the validation: the spec delta written from the final state against the spec at the start (never from the turns' history), the tests for the final behaviour, the verify, the review, the full suites, the browser test, then the commits on one yes (a page stub's bootstrap first). The person asked for no test during the loop: test-first resumes at the validation.
- `reference/rules.md` (**Three lanes**, the `.planning/` tree), `templates/rules/planning.md`, `templates/planning/blueprint.md`, the cheatsheet and the READMEs follow. `selo-ops` 2.6.0 knows the `mockup` skill.

## 2026-10-23 — selo 2.3.0: the next steps in the done footer

A step ended with its next prompts in code blocks, in no fixed shape: Selo Ops could not read them, and the `/build` proposed after a blueprint (session db28073d) was lost from the export. The rules' **End of turn** now puts them in the done footer, after the commit lines, one line each: `` Next: {summary in language.chat} · `{prompt}` ``, the most likely first; `Next:` stays in English, and the prompts are no longer repeated in code blocks above. `selo-ops` 2.3.0 exports them as the run's `next`. The `blueprint` and `setup` skills, which named the code blocks, and the cheatsheet follow.

## 2026-10-22 — selo 2.2.0: selo's subagents on their role's model, enforced by a hook

A skill passed the role's model when it spawned `reviewer` or `runner`; a skill that forgot, a call that named another model, or an `Explore` spawned with no model ran off the manifest, silently. The proposal is `docs/revamp-2.2.0/proposal.md` §6; its spike showed the rewrite applies to the Agent tool, headless and in the desktop app, with `updatedInput` alone.

- **The model hook.** `hooks/hooks.json` gets a `PreToolUse` hook on `Agent|Task`, `scripts/agent-model.mjs`: it reads `models` from the project's `selo.yaml` (`manifest.mjs`, presets resolved) and, when the call's `model` differs from its role's, prints `updatedInput`: every field of the call kept, `model` replaced. No permission decision, so no permission prompt is skipped. Nothing outside a selo project or on a manifest that fails to parse.
- **Which agent.** `selo:reviewer` / `reviewer` and `selo:runner` / `runner`: always their role's model (the manifest is the project's decision). `Explore` and `Plan`: `explorer` and `planner` only when the call names no model (a lead may want a stronger search on purpose). Any other agent is untouched.
- **The skills keep passing the role's model**: the hook is the guard, not the source (`docs/manifest.md`, "Models"; `reference/rules.md`, **Subagents**). The lead's transcript keeps the call as written; the subagent's transcript shows the model it ran on.
- `manifest.mjs` is unchanged: `selo-ops`' copy stays identical.

## 2026-10-22 — selo 2.1.0: the ops export moves to its own plugin, selo-ops

The export reached Selo Ops only from sessions where `selo` was enabled, and left at once without a `selo.yaml`: a session in any other workspace never showed on the dashboard. Enabling `selo` at user scope would list every `/selo:*` skill in every session; a user-level hook pointing at this repository would run its working copy, outside any version. The proposal is `docs/revamp-2.0.0/ops-plugin.md`.

- **`selo-ops`, a plugin of hooks only**, in the same marketplace, enabled once at user scope: `claude plugin install selo-ops@selo --scope user`. It adds nothing to a session's context. **A selo project now needs it to reach Selo Ops.**
- **`selo` keeps the commit hook only.** `scripts/ops.mjs` is a stub: `mark` prints nothing and does nothing, as before; the skills, `reference/rules.md` **Marks** and the allow of `templates/settings.json` are unchanged (the `selo-ops` hook reads the command, whatever the plugin's path). `tests/ops.test.mjs` moved to `selo-ops`.
- **Roll-out order.** Update `selo` in each selo project first, then install `selo-ops`: a project still on `selo` 2.0.x with `selo-ops` installed would write every event twice.
- **Shared scripts.** `selo-ops` carries byte-identical copies of `manifest.mjs`, `spec-check.mjs`, `commit-hook.mjs` and `slots.mjs` (a plugin cannot import another's files); `selo` stays their source, and a test of `selo-ops` fails when a copy differs.

## 2026-10-22 — selo 2.0.3: the request read past the harness's context blocks

Selo Ops showed « Demande non lisible dans l'export » for prompts sent from an artifact view: the desktop app puts an `<artifact-view-context>` block of 200+ characters before the person's text, and the 200-character cut kept only the start of that block.

- **Leading blocks stripped before the cut.** `parsePrompt` unwraps a leading `<pasted_content>` and drops any other leading closed block (a view context, a reminder), then cuts at 200. An unclosed tag is kept as text. The lane is read on the stripped text too: a `/selo:{lane}` typed after a view context now opens that lane instead of a `free` run.
- **Hand-back test fixed.** The `<agent-message` test read `^s*` instead of `^s*`: a hand-back with leading whitespace opened a run.
- An interrupted turn (Esc, or a process killed with no `SessionEnd`) stays `working` in the export: no hook fires then. Selo Ops reads it from Claude Code's status files (§6), as this export's contract already says.

## 2026-10-22 — selo 2.0.2: the subagent's type and its hand-back in the ops export

Selo Ops, on the first real sessions: a subagent run lost its type as soon as it ran a skill, and a subagent's hand-back showed as a new turn of the session, its report as the request.

- **`agentType` on a run.** `SubagentStart` sets it from `agent_type`; a skill run by the subagent no longer erases it (`request` held the type, and the skill's arguments replaced it).
- **A hand-back opens no run.** Claude Code passes a subagent's report to the main loop as a `UserPromptSubmit` whose prompt starts with `<agent-message from="{agent_id}">`. When that id is a subagent run of the session, the main run continues (`working`) instead of a `free` run opening.

## 2026-10-22 — selo 2.0.1: the model and the subagents' tasks in the ops export

Selo Ops showed no model and no subagent task: every session file of the first real sessions had `model: null`, and a subagent run held only its type.

- **`model` from the transcript.** `SessionStart` carries no `model`, neither in print mode nor in the desktop app. Each `Stop` now sets it from the transcript's last assistant message (a `<synthetic>` one skipped).
- **A subagent run has its `task`.** `SubagentStart` carries no prompt. A `PreToolUse` on `Agent` (or `Task`) queues the call's `description` (else its `prompt`) in the session's `pendingAgents`; the next `SubagentStart` of that type takes it as the run's `task`. Two calls of one type started together may swap their tasks.

## 2026-10-22 — selo 2.0.0: pages and domains, blueprint and build, one plugin

**Breaking.** A project in the older layout (a `factory.yaml`, a `selo-flow.yaml` or a `.planning/features/*/00_spec.md`) must run `/selo:setup update` before any other skill: `fastlane`, `blueprint`, `build`, `autopilot` and `review` refuse it and give that prompt. Every project set up before this version runs it, if only to get the ops marks allowed (below). selo-flow 1.0 was never installed in a project: the projects come from factory 0.8.0, whose layout 1.0 kept, so the migration goes from that layout to 2.0 in one step.

1.0's specs were one file per area and grew with every request; its plans spelled out each file and step (a plan was 54 % of the code it built) and still drifted; the board was a second plugin to keep in step; two sessions on one area collided on its `(planned)` FRs; the person had no way to start the app outside a session, and two worktrees fought over the same ports. The proposal and its prototype are in the repository's `docs/revamp-2.0.0/` (`proposal.md`, `ops-export.md`; the prototype run on branch `proto/blueprint-v2`: a 35-line blueprint was enough for opus to build a two-component page, every FR built, no question).

- **One name: selo.** The plugin and its marketplace are `selo` (install `selo@selo`), the prompts `/selo:…`, the manifest `selo.yaml` (first line `selo: {version}`), the tagged blocks `<!-- selo:begin/end {id} -->`. Skills renamed: `init` → `setup`, `implement` → `fastlane`, `grill-me` → `grill`, `test-in-browser` → `try`. The board (`selo-flow-board`) is removed: Selo Ops reads the ops export instead (below). The done footer stays, lighter ("Selo Ops reads it"), and its `> ` recap line says what the whole job achieved, not only the last turn.
- **Pages and domains.** A spec is one page (`.planning/pages/{slug}.md`, a business slug, its route on a `Route:` line; `pages/{component}/{slug}.md` from two fronts on) or one domain sheet (`.planning/domain/{slug}.md`) for the rules several pages share. Ids, the `Spec:` line, `spec-check` and the commit hook stay; `(planned)` is gone.
- **Three lanes.** `/selo:fastlane {request}` codes a request with its spec change in the same commit; it takes a request only (its 1.0 plan-folder mode is gone), and its commit scope is the page, the domain or `app`. `/selo:blueprint {request}` writes one screen (the spec delta, the business decisions, the stages and their commit subjects, the tests, the Progress) and commits it on one yes. `/selo:build {blueprint}` chains its stages in one session, one commit each, records the detail decisions under `### Decided during build`, and its last stage merges the delta into the page and domain specs (`spec-check --merge`; a semantic conflict stops for the person). `write-spec` and `write-plan` are removed. On the base branch, the one-checkout rules of 1.0; on another branch, the worktree variant: the work lands squashed as one commit on the base branch at the person's yes, never with `Spec: pending`.
- **Review scopes.** `/selo:review` takes nothing, a range or files, `{blueprint}` (its work), `blueprint {blueprint}` (the blueprint itself, before the code) or `{slug}` (a page or a domain sheet against the code, with the open blueprints that touch it: their delta is "in flight", not a finding). The 1.0 plan and area scopes are gone. The reviewer checks each FR of the delta, and each decision taken during the build against it.
- **Autopilot on the lanes.** Input: a free request or a blueprint (resumed at its Progress; a legacy one is refused). It picks the lane as the rules say; ` — fastlane`, ` — blueprint`, ` — until blueprint` and ` — no browser` steer it (` — no browser` replaces ` — without browser test` everywhere). A build subagent without the Agent tool commits its last stage and reports "review needed": autopilot runs the reviewer, then the build again with ` — review: {findings}`, before the delta is merged.
- **Docs reduced.** `reference/rules.md` holds every shared rule (was `workflow-rules.md`), `docs/cheatsheet.md` the commands, the three lanes and the flow diagram, `docs/manifest.md` the manifest's format. `docs/workflow.md` and `docs/flow.md` are removed; the plugin README is install and the folder map.
- **Setup on an existing repository.** A front that already holds code adds a route scan to the interview: the stack pack's `## Routes` section says where its routes live (`react-express`: `src/router.tsx`), else an explorer reads the front; the person validates the list, and each route gets a page stub (title, `Route:`, `Status: to bootstrap`), committed as `docs(app): bootstrap specs`. `/selo:setup specs [page …]` writes the stubs' specs from the code: one read-only explorer per page, observed behaviour only, a bug or a doubt as a `Q-NN` and never an FR, shared rules to domain sheets; one yes, one commit. The first fastlane or blueprint that touches a stub writes its spec first, in its own commit (`docs({page}): bootstrap spec`), then its delta: history keeps "what was" apart from "what changes". The reviewer reads a bootstrap commit as existing code.
- **`setup update` migrates a 1.0 project.** It renames the manifest and rewrites the settings (the `selo` marketplace, `selo@selo`, the board's entries removed), moves each area to a page or a domain sheet (asked once per area, recommended from the front's routes), moves shared rules to domain sheets on a yes, rewrites the specs to the templates (checked by the reviewer), moves the plans to `.planning/blueprints/{date}-{name}.md` with a `Legacy:` line (never built; an unfinished one is rewritten as a blueprint), turns urls into ports, and adds the stack pack's missing commands. Played on a copy of `samples/todo-app` (`docs/revamp-2.0.0/step3-migration.md`), then for real by a session on a branch of the sample (question round, reviewer, build and tests, a run on a slot): its findings set where `demo_port` goes (beside `port`, in the pack's block), give each file one change and one question, add the `Demo:` line to the component's `CLAUDE.md`, bring component `CLAUDE.md` lines still word for word 1.0 to the pack's 2.0 template, move the glossary rows a domain sheet takes over out of the root table, give the reviewer a migration review, and point an empty demo seed to the prompt that fills it. `spec-check` now checks the ids a spec cites in another file.
- **The app on a slot.** `scripts/run.mjs` starts the components named and the ones they need on this worktree's slot (port = base + 10 × slot; this root's live run, else its last slot when free, else the lowest free one; a dead pid or a taken port frees or skips a slot). It awaits each url, prints one `SELO_RUN` line and stays in the foreground; `--stop` stops it, `--demo` starts the demos (one demo per slot, exit code 3 while another session holds it). Each component gets `PORT`, `SELO_SLOT` and its peers' `{NAME}_URL`. `run.mjs` never kills a process it did not start (each record holds the boot time). `/selo:run [component | all] [— demo | — stop]` drives it from a session; `try` tests on the slot's demo, and compares with the blueprint's `## Mockup` when there is one. The manifest takes `port` and `demo_port` instead of `url`, `serve_url`, `demo_url` (still read). `setup` writes `selo-run.mjs` at the project root: it finds the installed plugin and starts the app outside a session (Ctrl+C stops it all); the `react-express` pack adds `npm run app`.
- **The `react-express` pack reads its ports.** The front's `vite.config.ts` takes `PORT` (strict) and proxies `/api` to `API_URL`; the API reads `PORT`; no script passes `--port`. In its templates the `{{api_url}}` placeholder becomes `{{api_port}}`, `{{port}}` is new, `{{url}}` is gone. Every serving pack gets a `## Ports` section.
- **The ops export for Selo Ops.** The plugin's hooks (SessionStart, UserPromptSubmit, PreToolUse Skill, PostToolUse, SubagentStart/Stop, Stop, StopFailure, SessionEnd) write one JSON per session and one per project under `~/.claude/selo/` (`SELO_OPS_DIR`, else `CLAUDE_CONFIG_DIR/selo`): silent, exit 0, under 5 s. `node scripts/ops.mjs scan {root}` writes a project that has no session. `fastlane` and `build` mark their substeps (`rules.md`, `## Marks`: `node scripts/ops.mjs mark …`), and `rules.md` says what Selo Ops reads at the end of a turn (the footer, a commit's closing code block, a question). **A project set up before this version must run `/selo:setup update`** to allow the marks in its settings, or an autopilot in `acceptEdits` stops at the first mark.
- **Opus implements.** The `standard` preset is planner opus, implementer opus, reviewer opus, runner haiku, explorer haiku: a blueprint no longer spells out the files, so the implementer takes those decisions. A new `lean` preset keeps sonnet as implementer; under autopilot, its blueprints settle more of the detail choices in their Technical defaults.

**Rollback.** To stay on factory 0.8.0, do not run `/selo:setup update`: the project keeps `factory@webapp-factory` from its `webapp-factory` marketplace. That marketplace is a directory and serves whatever its folder holds; once this repository is on 2.0, it holds no `factory` plugin any more. Point the project's `extraKnownMarketplaces.webapp-factory.source.path` at a checkout of 0.8.0 (`git worktree add ../webapp-factory-0.8 9259594`, the commit 0.8.0 was installed from), run `claude plugin update factory@webapp-factory --scope project` in the project, and open a new session. The two versions have different names, so one machine holds both, one per project.

Projects: install `selo@selo` (a factory 0.8 project: remove `factory@webapp-factory` and `factory-board@webapp-factory`; a selo-flow 1.0 one: remove `selo-flow@selo-flow` and `selo-flow-board@selo-flow`; then add the `selo` marketplace), or run `claude plugin update selo@selo --scope project`; open a new session, run `/selo:setup update`, then open a new session again. Version 2.0.0.

## 2026-10-21 — selo-flow 1.0.0: two lanes, living specs, the base branch shared

The review of 46 claude-companion sessions found the same costs again and again: a small request went through a spec, a plan and four commits; a squash swallowed another session's commit; an autopilot stopped on a dirty tree that was not its own; specs grew a history nobody read and drifted from the code once a request skipped them; the browser test hit the person's own servers; `retro` was never run. The proposal and the plan that answer it are in the repository's `docs/revamp-1.0.0/`.

- **The factory is renamed selo-flow.** The plugin `selo-flow`, its board `selo-flow-board`, the marketplace `selo-flow`, the prompts `/selo-flow:…`, the manifest `selo-flow.yaml` (its first line `selo-flow: {version}`), `factory-init` renamed `init`, the board's export folder `~/.claude/selo-flow-board/`. One name everywhere.
- **Two lanes.** The fastlane (`/selo-flow:implement {request}`) codes a request with no spec step and no plan, its spec delta in the same commit, one commit per component; the feature lane writes the spec, the plan and the stages. `autopilot` reads the code first (an `Explore` subagent, writing nothing) and picks the lane: the fastlane for one component with no new business rule or entity; ` — fastlane` and ` — with plan` force it. A fastlane that meets a new rule or entity stops before its commit.
- **The spec follows the code.** A spec describes an area (a screen, a route, a domain) as it behaves today, in the present tense: no `Status`, no `Updated`, no decisions section (two sessions fought over the date line). Every change of behaviour updates its area's spec in the same commit, without asking when it restates the request; an area with no spec gets a three-line stub, never the question "do we create the spec?". New FRs are `(planned)` until built; a replaced FR is deleted and its id put on `Retired:`. `write-spec {slug} — rewrite` brings an old spec to this shape once.
- **The `Spec:` line and `spec-check`.** Every code commit carries `Spec: {slug} +FR-48 ~FR-13 -FR-07` or `Spec: none ({reason})`, checked by `scripts/spec-check.mjs` (duplicate, retired or missing ids, the FRs still `(planned)` at a plan's end, the next free ids). A `PreToolUse` hook on `git commit` warns, never blocks, on a code commit without the line, on `-a`, `git add -A`, `git add .` or `--amend`, and on a spec whose ids fail: free sessions cannot run the script from their `CLAUDE.md`, and the 16 October hooks had shown that a refusal costs a round trip on every false positive. `review {slug}` checks a whole area against the code.
- **No branches, no squash, one review.** Everything is committed on the base branch, each commit naming its files (`git commit --only`), never `-a`, `add -A` or `--amend`; a file another session is editing is waited for, then left; a dirty tree no longer blocks; a test failing outside the work's files is marked `[-]`, not investigated. These rules sit in a tagged block of the project's `CLAUDE.md`, so sessions without a skill follow them. ` — with review`, ` — final review`, ` — close the branch` and the squash are gone: the last stage reviews the whole work once; `/selo-flow:review {plan folder}` settles what it left open.
- **Decisions in two lists.** *Business decisions* (at most five, what the person would want to check) then *Technical defaults*, in the plan in every mode, in the commit body and the report in the fastlane. `grill-me` asks through the session's question tool, the recommended answer first, two rounds at most, the rest left as `Q-NN`.
- **The browser test runs on the demo.** `commands.demo` and `demo_url` start seeded data on their own ports, in the background, under `{git-common-dir}/selo-flow/demo.lock`, and stop after the test: the person's servers and data are never touched, two sessions never share a demo. It runs by default on the last stage; ` — without browser test` skips it. `wt.exe` and "never restart a server" are gone. The `react-express` pack ships `npm run demo` (in-memory PGlite seeded by `src/seed/demo.ts`, Vite in the `demo` mode with `--force`) and allows Vitest on the front's pure `.ts` modules.
- **`init update`.** The plugin's parts of the root `CLAUDE.md`, `docs/CONTRIBUTING.md` and `.claude/rules/memory.md` sit between `<!-- selo-flow:begin {id} -->` and `<!-- selo-flow:end {id} -->` tags; `init update` rewrites them, overwrites the plugin's own files, adds the missing keys (the manifest's version, the settings with the old `factory` ids renamed), renames `factory.yaml`, and never touches code, specs or plans. A project from before 1.0.0 is rewritten once, read through `git diff`. `samples/todo-app` is updated this way.
- **The push deny rule matches.** The sample's fastlane trial showed Claude Code reading `Bash(git * push:*)` as a literal prefix (the `*` is not expanded before `:*`): the rule never matched `git -C x push`. `git * push*` would match, but also every commit whose message says "push". The template, this repository and `samples/todo-app` now deny `git push:*`, `git -C * push*` and `git -c * push*`; `init update` replaces the old form.
- **What the branch's review fixed.** A plan's review took every commit since its `plan.md`, other sessions' included: it now takes the plan's commits, those with its scope (`workflow-rules.md`, **Where commits go**). An unknown key under `models` or `language` is warned (an old `advisor:` survived silently), so is a `demo` without `demo_url` (the browser test then falls back to the dev servers). `spec-check --plan` on a folder with no `plan.md` exits 2 with a message instead of a stack trace. The commit hook also reads the files a `git add` stages in the same command. `grill-me` says what `write-spec` does: it runs on a new area. In the project's `docs/CONTRIBUTING.md`, only the process steps are the plugin's block; the conventions are the project's, and say the `Spec:` line. `init update` keeps a placeholder the manifest does not hold (`{{ui_language}}`).
- **Removed.** `retro` (never used: the plans' Deviations carry the lessons), the `advisor` role (nothing applied it), the parser's silence on an unknown key (now a `warnings` entry). The board's entries moved to its own `CHANGELOG.md`: their version numbers collided with the plugin's.

Projects: remove `factory@webapp-factory` and `factory-board@webapp-factory`, add the `selo-flow` marketplace, install `selo-flow@selo-flow` and `selo-flow-board@selo-flow`, run `/selo-flow:init update`, then open a new session. Version 1.0.0.

## 2026-10-21 — A free request answered without a commit carries a recap too

- **The done footer without commits, off the workflow.** A session of claude-companion worked on a free request and ended its turn without a commit, so with no footer, and the board exported its off-workflow run `awaiting-answer` with no recap. The companion had nothing to show for a session whose job was done. A free request (no skill) answered without a commit now ends with the footer too, its `> ` recap line alone; a commit question, a failure or an open question still ends with none, and a skill's turn keeps the footer for its commits. The board already reads a footer with no commit line (`commits: []`, phase `job-done`). Projects initialised earlier get it by replacing the `**Done footer.**` paragraph with the one of `templates/CLAUDE.md`; `samples/todo-app` has it. Version 0.8.0.

## 2026-10-20 — A free request ends with the done footer too

- **The done footer in the project's `CLAUDE.md`.** A session of claude-companion asked to rework a tile's design, outside the workflow, committed and stopped on "nothing was pushed": no `## ✅ JOB DONE`, so the board recorded its run with no recap. The rule already covered a direct request, but it lives in the workflow rules, which only a skill reads. The project's `CLAUDE.md`, always loaded, now carries it, as it carries the servers' rule. Projects initialised earlier get it by adding the `**Done footer.**` paragraph of `templates/CLAUDE.md`; `samples/todo-app` has it. Version 0.7.1.

## 2026-10-20 — The done footer carries a recap

- **A `> ` recap line under `## ✅ JOB DONE`.** The companion app shows where each session stands (at work, waiting for a commit's yes, waiting for an answer, job done) and, once a job is done, what it achieved. The footer's commit subjects are in the repository's language and say what changed in the code, not what the person got. The footer now opens with one line in the chat language, 120 characters at most, read by the board (`factory-board` 0.11.0, export `schemaVersion: 2`) from the turn's final text, as are the commit question's closing code block and the footer itself. A footer without the line still works: the companion falls back to the commits. Version 0.7.0.

## 2026-10-20 — Servers start in Windows Terminal

- **Every server in a Windows Terminal tab.** A server an agent started ran as a background command of the session: the person could not see what was running, its output was hidden, and it died with the session. The person wants everything open in their terminal. The workflow rules' new **Starting a server** section says how any server is started: where `wt.exe` is on the PATH, in a tab of one Windows Terminal window, `factory`, titled after its component (`wt -w factory nt --title {component} -d {path} cmd /k "{serve}"`); `cmd /k` keeps a crashed server's tab open on its error. Elsewhere, the background command as before, so the plugin keeps working off Windows. The agent cannot read a tab's output, so it polls the server's address and, when it stays silent, sends the person to the tab. `test-in-browser` follows the rule; the project's `CLAUDE.md` carries it too, since a plain "start the API" loads no skill. Projects initialised earlier get it by adding the `**Servers.**` paragraph of `templates/CLAUDE.md`; `samples/todo-app` has it. Version 0.6.0.

## 2026-10-20 — A place for ideas

- **`.planning/ideas.md`, the ideas of a project.** The person often has ideas for a project and nowhere to put them: a spec is too early, the technical debt is for what is wrong, and the memory is for facts. `factory-init` now writes `.planning/ideas.md`, dated items grouped by scope (one section per component, feature or `app`), so the ideas of one area read together, and the project's `CLAUDE.md` (always loaded) tells every agent to append an idea there when the person asks, and never to act on it. Only the person removes an idea, once it has become a spec or been dropped: no skill of the workflow edits the file. Projects initialised earlier get it by adding the file from `templates/ideas.md`, the `## Ideas` section of `templates/rules/planning.md` and the `**Ideas.**` paragraph of `templates/CLAUDE.md`; `samples/todo-app` has them. The factory keeps its own at the repository's root, `IDEAS.md`. Version 0.5.0.

## 2026-10-20 — The retro: each session draws its lessons

- **`retro`, an After Action Review per session.** Nothing in the workflow asked what went well, what went badly and what to change, so a correction the person made in one session was made again in the next. The person wanted the repository to improve itself at every session, after the US Army's After Action Review. `/factory:retro` answers its four questions from the session's evidence (the plan or the agreed approach, the commits, the failures, the reviewer's findings, the person's corrections) and writes `.planning/retros/{timestamp}-{name}.md`: at most five lessons, each with its evidence, its one destination and the exact change, status `open`. A session that taught nothing writes no file, so no lesson is invented.
- **One folder, with or without a plan.** A section of the plan would have missed most sessions: the default path has no plan, and a past plan is never edited. One file per session, not one shared list, so two branches never collide on its last line.
- **Recorded now, applied later.** The retro applies nothing: one session is one data point, and a rule written from it alone may be wrong. `/factory:retro apply` takes the open lessons of every retro, groups the duplicates, proposes each change on the person's yes and records its status. A lesson for the factory is never applied in a project, whose plugin runs from its cache: it becomes a proposal the person carries here, `forwarded`.
- **Offered, never forced.** `/factory:retro` is the last next prompt of every step (the rule is in the workflow rules' `## Next prompts`), and `autopilot` gives it in its report; no hook runs it in the background, whose untriaged candidates pile up. Projects initialised earlier get the `retros/` folder by updating their `.claude/rules/planning.md` from the template; `samples/todo-app` has it. Version 0.4.0.

## 2026-10-19 — Autopilot: one command to developed code

- **`autopilot` chains the workflow with no click.** Every step was interactive (the grill's rounds, the spec's and the plan's yes, one stage per session with its questions), so a feature took a person at the keyboard from the spec to the last stage. The person wanted to launch one command and come back to a finished branch. Separate sessions cannot chain themselves in the desktop app, so the chain is made of fresh-context subagents in one session (CLI, desktop and cloud alike): the spec, the plan, each stage, the final review, each on its role's model, each committed before the next starts. It starts from a request, a slug with a spec or a plan folder (resumed at its Progress), stops early on ` — until spec` / ` — until plan`, and tests in the browser only with ` — with browser test`.
- **Autonomous mode of the skills.** `write-spec`, `write-plan`, `grill-me` and `implement` take a ` — autonomous` marker, sent only by `autopilot`: no question, every `grill-me` question answered with its recommendation (now mandatory, or an explicit `no recommendation possible` with the reason, which stops the pipeline with nothing written), every default taken, and a `## Decisions taken autonomously` section in the spec and the plan as the person's record. The hard rules hold: never push, integration tests `[-]`, the squash proposed as a prompt and never run, stage commits with the Progress subject. The rule is in the workflow rules (`## Autonomous mode`), and the subagent rule now allows a subagent that has the Agent tool to spawn `reviewer` and `runner`.
- **Prerequisite.** The session must run in the `auto` or `acceptEdits` permission mode with the components' commands allowed, else the subagents stall on their first prompt; the skill says so before its first step.

## 2026-10-19 — The spec opens the feature branch

- **`write-spec` proposes the branch.** A spec written on its own, on the base branch, was committed there: only `write-plan` and `implement` created the feature branch, so a feature started by its spec left `docs({slug}): spec` on `main` and the plan found a branch to cut with the spec already behind it. Designing a flow where one session orchestrates the spec, the plan and the stages on the current branch made it visible: the first step must settle the branch. `write-spec` now does what `write-plan` does: on the base branch, its commit confirmation names a new `feat/{slug}` and creates it on the yes; on another branch it stays there. Called mode is unchanged: the caller holds the branch. `.claude/rules/planning.md` names it among the branch creators; projects initialised earlier update it from the template, `samples/todo-app` has it.

## 2026-10-19 — Plan finalized replaces the branch close

- **A plan is finalized on its own.** The board's last step, « Clôture de la branche », waited for a prompt the person had to send, and the board could not see the squash happen: on `samples/todo-app`, a home plan with every check done stayed « à fermer ». The person wanted the end of a plan to be automatic and named after the plan, not the branch. A plan is now finalized once every stage of its Progress and its Validation's `Review` are ticked; the board reads it from `plan.md` (`plan finalisé`), and its timeline ends at « Revue finale ».
- **The optional items no longer hold a plan back.** `Tests`, `Browser test` and `Integration tests` may stay `[ ]` (not run), be ticked, or be marked `[-]` (declined): the checklist still records which. Only `Review` is never skipped.
- **The squash is proposed by the step that finalizes the plan.** The last stage (when its review ticks `Review`), the final review or `/factory:review {plan folder}` proposes it after its own commit, with the same checks and the message in a code block, on the person's yes; without a plan, the last stage does. The procedure moved to the workflow rules (`## Plan finalized`), shared by `implement` and `review`. The board does not track it; `— close the branch` stays for a squash the person put off. Projects initialised earlier get the rule by updating `.claude/rules/planning.md` and `docs/CONTRIBUTING.md` from the templates; `samples/todo-app` has it.

## 2026-10-19 — The docs catch up with the skills

A review of the repository before its first real project found rules the skills had left behind.

- **The review per stage is optional everywhere.** `implement` ran the reviewer only on ` — with review` since 2026-10-17, but the workflow rules, the project `CONTRIBUTING.md` template and the root README still said "before every stage commit". The three now say what the skill does: on request after a stage, always at the plan's final review.
- **A clean `/factory:review` counts.** It never ticked the plan's `Review` item, so the final review ran the reviewer again on the same code. `/factory:review {plan folder}` now reviews the plan's implementation and, when nothing is left, ticks `Review` and proposes its commit; the final review then settles only the other items. The findings still live in the session only: the fix prompt runs there, or gets them pasted.
- **`architect` and `senior-dev` are gone.** They wrapped `write-spec`, `write-plan` and `implement` in a subagent, and those skills ask the person at every decision (the grill offer, the commit's message, the explicit yes), which a subagent cannot: they either stalled or skipped the yes. Their reason, the model guard, went on 2026-10-16; the session runs the skills on the model the person picked. `reviewer` and `runner` stay.
- **One model per role instead of a `premium` preset.** The premium set (Fable for planning and review, Opus for the code) fitted nobody as a block; `factory-init` now asks for each role with the `standard` preset as the recommended answers, and writes the map of the changed roles only. `premium` is no longer a known preset.
- **No stack word in the plugin's docs.** `docs/manifest.md` showed a `.NET` component and `factory-init` named its files, against the rule of this repository's `CLAUDE.md`; the examples are now the `react-express` pack's commands.
- **The sample carries the current contract.** `samples/todo-app` was initialised before `serve` and `serve_url` and before the `Tests` Validation item; it has them now.
## 2026-10-17 — The browser test starts the servers

- **`test-in-browser` starts the local servers that do not answer.** At the browser test of `samples/todo-app`'s home plan both servers (api, web) were down; the skill could only hand the start commands over and wait, so the person had to authorise the start by hand, and asked for the default to be reversed. The skill now checks the tested component and the components it `needs`, starts each silent one in the background in stage order, waits for it to answer (bounded, then reports its error and stops), never touches a server that already answers, and says in its report which servers it started and left running.
- **The start command is in the manifest.** A new `commands.serve` and a `serve_url` per component, read by `scripts/manifest.mjs` (`serveUrl`, defaulting to `url`), rather than a command picked out of the "Local run" prose: the parser stays the one reader of how a component runs. `serve_url` is not `url`, which makes a component browser-tested. A component without them (projects initialised earlier, `samples/todo-app` among them) falls back to its `CLAUDE.md` "Local run" for both the command and the address, and the report suggests adding the keys; with no address at all the server cannot be checked, so the skill asks. The `react-express` pack chains the migrations before the API's dev server (`npm run db:migrate && npm run dev`): `serve` only runs when the API is down, which is when PGlite allows a migration.

## 2026-10-17 — Commit messages proposed before the commit

- **Every commit question shows its message.** The pack's commit was asked as a bare "commit?", and the person only saw the message once it was in the history, too late to correct it cheaply. A request to approve a commit now shows the exact message in a code block, and the yes covers both. The rule is in the workflow rules (`## Commits`), in the template of a project's `CLAUDE.md` (for requests made outside a skill), and in this repository's `CLAUDE.md`.
- **Stage subjects are announced with the plan.** A stage commit is made without a question, so its subject is now written beforehand: a `Commit:` line under each stage of the plan's Progress, approved with the plan, or the approach without a plan. `implement` uses it and says so when the work made it change. Projects initialised earlier get the `Commit:` line by updating their `.claude/rules/planning.md` from the template.

## 2026-10-17 — A TypeScript pack replaces the .NET / Angular one

- **`react-express` replaces `dotnet-angular`.** The next projects are full TypeScript (React front, Express API), and a pack is only worth keeping for a stack a project uses; the .NET / Angular pack stays in git history (last present in `7fdb9ac`). The workflow does not change: the same `handoff` / `prepare` pair carries the API contract to the front (OpenAPI generated from zod, types generated with `openapi-typescript`), and the same table-driven skills read their facts from the component's `CLAUDE.md` (`drizzle-migrations` for `ef-migrations`, `write-api-tests` for `write-integration-tests`, `openapi-client` rewritten).
- **PostgreSQL through PGlite for local runs and tests.** The database had to run with `npm ci` alone, on Windows, for anyone trying a project: PGlite is PostgreSQL in WebAssembly, in the Node process, with no Docker and no native build; deployment uses a real PostgreSQL with the same migrations. SQLite was set aside: its drivers need a native addon or a given Node version, and moving to PostgreSQL later means rewriting the migrations.
- **Route tests run with the fast suite.** They hit an in-memory PGlite, no external system, in seconds: the reason integration tests never run unasked does not apply, so they belong to the api component's `test` and run at the end of every stage. The pack declares no `integration_tests`; the rule still holds for tests that reach real systems.

## 2026-10-17 — The pane set aside, the plugin used from the project

- **`factory-helper` is out of the marketplace.** It followed the workflow while the workflow still moved, so it lagged behind the skills; it comes back once the workflow settles (last present in `b794003`). New projects no longer enable it, `factory-init` no longer ignores its `.factory-state/` folder, and the docs no longer send the person to it for the next step's model: the manifest's preset says which model each role is meant for.
- **The plugin reaches into no project.** `dev.ps1`, which started a project's session from this repository with the plugin loaded from disk, is gone, with the paths of the projects the plugin was tried on. A project installs the plugin from the marketplace and uses it; the plugin knows nothing of any project but the one its session runs in.

## 2026-10-16 — The lead chooses its subagents

- **The two hooks are gone** (`require-runner`, `delegate-exploration`, with the manifest's `hooks:` switches and `FACTORY_ALLOW_INLINE_RUNS`). `require-runner` denied a one-line `find` to the lead working on the plugin itself, and every denial costs a round trip and a workaround; the exploration counter denied the fifth `Grep` of a search that needed six. The model knows when a full test suite or a build would flood its context, and the workflow rules now say what each subagent is for (`runner`, `Explore`, `reviewer`, `architect`, `senior-dev`) and leave the call to the lead. Only the review stays a subagent by rule: its value is in having no stake in the code.
- **The model guard is gone.** Three skills checked the session's model against their role and re-spawned themselves on the right one; the person already picks the session's model, and the pane shows the one recommended for the next step. A subagent is still spawned with its role's model.
- **Integration tests: the rule, not the ritual.** They still never run unasked; the lead no longer has to quote the person's request word for word to `runner`, and `runner` no longer refuses without the quote.

## 2026-10-16 — A plugin, one project per repository

- **The repository is the plugin** (`plugins/factory/`, `plugins/factory-helper/`, their marketplace); each project is a repository of its own that enables it. Two other layouts were tried the same day and dropped: projects as separate repositories under a git-ignored `workspaces/` folder of the plugin's repository (every git command needed the project's path, the parent `CLAUDE.md` leaked into nested sessions), then a monorepo holding the plugin and the apps (a project selection in every prompt and in the pane, for a benefit no project needed yet). One project per session: nothing to pick, paths start at the root.
- **`factory.yaml` replaces the ```factory block of the root `CLAUDE.md`.** A tool reads the manifest without parsing Markdown, and the parser finds it from any folder of the project. The component block stays in each component's `CLAUDE.md`: a component keeps its instructions when it moves.
- **What goes where.** Useful to two projects or more: the plugin. Specific to one project: that project. The rule keeps the plugin reusable and the projects' quirks out of it.
- **Skills under the `factory:` prefix** (`/factory:implement`), the plugin's namespace, so a project's own skills never collide with them.
- **The pane reads the folder it runs in.** No project list, no selection: the session is the project.

## 2026-10-16 — Founding rules

Brought from the tooling of one .NET / Angular project, where each of them was learnt the hard way.

- **Never push.** An agent that pushes publishes a mistake before a human saw it; a human pushes.
- **One stage per session.** A stage spanning two components in one session ran out of context mid-way and lost track; a fresh session resumes from the plan's Progress ticks and the branch's commits.
- **Review before every stage commit**, by a read-only agent with no stake in the code: the author of a change does not see what it misses.
- **Silence is not approval.** A spec or plan committed on an unanswered summary was reworked twice; it is committed only after an explicit yes.
- **Mechanical work goes to `runner`.** Build, test and lint output floods the lead's context and buries the decision it has to make; a hook denied those commands in the lead session, and the lead read a short report. (Hook dropped the same day, see above; the advice stays.)
- **Exploration bursts are capped.** A lead reading twenty files in a row drifted from the task; past a few calls a hook sent the search to a cheap subagent. (Dropped the same day, see above.)
- **Integration tests never run unasked.** They hit real systems (databases, containers, external services) and take minutes; the person names them when they want them.
- **The spec has one writer** (`write-spec`). Specs edited from a plan or from code drifted from the business meaning; every delta goes through the skill and ships with the change that motivated it.
- **Model guard.** A plan written on the implementer's model was shallower than one written on the planner's; each skill checked the session's model against its role and delegated when it did not fit. (Dropped the same day, see above; the preset still says which model each role is meant for.)
- **Caveman voice between agents**, normal prose for the person: tokens between agents are cost without a reader.
- **Stack-agnostic skills.** The words of a stack live in `stacks/` packs and in the components' `CLAUDE.md`, never in the skills, so the same workflow runs on the next project without porting.

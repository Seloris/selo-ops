---
name: pilot
description: "selo picks the lane of a free request (fastlane or blueprint) and runs it, interactive or autonomous (--questions); resumes a committed blueprint; lands registered worktrees from the base checkout (land). Use for a request to change the app when the person does not name a lane, or to leave a work to run alone."
argument-hint: "[request | blueprint | land {worktree…} [--yes]] [--mockup [{file}]] [--fastlane | --blueprint] [--until-blueprint] [--single-commit] [--no-browser] [--model {model}] [--review] [--code-review] [--target {branch}] [--worktree [{name}]] [--questions {none|unforeseen|business|all}]"
---

# Pilot

For `land` alone, read only `${CLAUDE_PLUGIN_ROOT}/reference/rules-landing.md` (**Who lands**, **Conflicts**, **The landing** step 4), and `rules-ops.md` before the turn's last message; never `rules.md` whole: **Land** below is enough. Otherwise read `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` and `rules-autonomous.md` first, `rules-orchestrator.md` in autonomous mode, `rules-ops.md` before a turn's last message, then as needed: `rules-worktree.md` on a branch other than `baseBranch` or with ` --worktree`, `rules-landing.md` when its landing comes; `rules-blueprint.md` for the blueprint lane; `rules-single-commit.md` with ` --single-commit` (or the setting); `rules-run.md` for the browser test. Then the manifest: `models` (one per role), `stages`, `baseBranch`, each component's `url` and `commands.demo`.

selo picks the lane; the person validates, or leaves. Two modes:

- **Interactive** (` --questions all`): the lane is placed by this session, said in one line, then run here, as if the person had typed its prompt.
- **Autonomous** (` --questions none`, ` --questions unforeseen` or ` --questions business`, `rules-autonomous.md`, `rules-orchestrator.md`): the session is the orchestrator: it runs the steps one after another, each as a fresh subagent, and reads only their reports.

**The mode.** Read the person's settings once, first, before ` --worktree` is resolved: `node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs` (never guess them); the steps get them as options, so none reads another copy. Without ` --questions`, its `questions` stands for the option, said in one line when it is not `all` (`Autonomous (SELO_QUESTIONS=none)`). An explicit ` --questions` wins over the setting. Its `singleCommit` is read the same way, whatever the questions, when the prompt has no ` --single-commit`. Its `worktree: always` (`SELO_WORKTREE`) adds ` --worktree` alone to a prompt without it, except `land` and a session already on a branch other than `baseBranch` and the target; so does a target other than `baseBranch` (` --target`, else its `target`: `rules-worktree.md`, **The target branch**). A person who wants the questions once types the lane's own command, or ` --questions all`.

## Input

`/selo-flow:pilot {input}`:

- **A free request**: the lane is chosen first.
- **A blueprint** `.planning/blueprints/{file}`: the blueprint lane from its build, resumed at Progress. A file absent from this checkout: say so and stop, naming the worktrees that hold it (`rules-worktree.md`, **The worktree follows the work**). `Spec merged` ticked: done, say so and stop. A `Legacy:` line: never built, say so and stop.
- **`land {worktree…} [--yes]`**: lands registered worktrees, **Land** below; ` --yes` (a landing request from Selo Ops carries it) is the person's yes.

Options, at the end of the prompt, in this order when combined: ` --mockup {file}`, ` --fastlane` | ` --blueprint`, ` --until-blueprint`, ` --single-commit`, ` --no-browser`, ` --model {model}`, ` --review`, ` --code-review`, ` --target {branch}`, ` --worktree [{name}]`, ` --questions {none|unforeseen|business|all}` (`/selo-flow:pilot {request} --mockup {file} --worktree {name} --questions none`):

- ` --target {branch}` (Selo Ops' « Branche cible », for this launch only): the branch the work branches from and lands on, over the person's `target` (`rules-worktree.md`, **The target branch**: checked, then recorded on the worktree's branch when the worktree is created, so the steps need no option). Read with ` --worktree`; ignored on a worktree that already exists.
- ` --worktree [{name}]`, read first (`rules-worktree.md`, **Choosing the checkout**), or added by the person's `worktree: always` (**The mode**): entered before anything else is checked, the uncommitted mockup of ` --mockup` copied there first. Passed on to the lane as given.
- ` --mockup` alone (no file after it): the mockup is drawn first, **Mockup step** below; the run then goes on as with ` --mockup {file}`, the file it validated.
- ` --mockup .planning/mockups/{file}`: a validated mockup, passed to the lane picked: the fastlane builds to it and compares; the blueprint cites it under `## Mockup`, and its build compares the page with it in its browser test. A missing file: say so and stop, naming the worktrees that hold it. A file without the validated mark (`rules-ops.md`): say it is still being iterated, give `/selo-flow:mockup revise {file}: {changes}`, stop (in both modes).
- ` --questions none|unforeseen|business`: the autonomous mode (`rules-orchestrator.md`); ` --questions all`: the interactive mode.
- ` --fastlane` / ` --blueprint`: force the lane of a free request. On an interactive run it is the same as typing that lane's command.
- ` --until-blueprint`: stop once the blueprint is committed. Implies the blueprint lane.
- ` --single-commit` (`rules-single-commit.md`), or the person's `singleCommit` (said in the mode's line when `on`): passed on to every `fastlane` and `build` step, before ` --no-browser`.
- ` --model {model}`: the review's model (`rules.md`, **A model the person asks for a review**): passed on to a fastlane or build lane run here (not to `blueprint`), and every `reviewer` this skill spawns runs on it, with its override line.
- ` --no-browser`: passed on to every `fastlane` and `build` step.
- ` --review` (« À relire ») and ` --code-review` (« Relire le code »): a functional review, a code review, at the work's end whatever the triage's signals (`rules.md`, **The triage**): passed on to every `fastlane` and `build` step as ` --force-review` and ` --code-review` (the lanes' ` --review` carries a finish run's findings), after ` --model`.

## Land

`/selo-flow:pilot land {worktree…} [--yes]`, in the checkout that holds the entries' base branch only, `baseBranch` or a work's target (`landing.mjs` refuses any other; from a worktree: say so, give the prompt to type in that checkout, stop). It runs `rules-landing.md`, **The landing**, step 4:

1. `node ${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs land {worktree…}` without `--yes`: for each `would land`, the landing shown, its commit message (subject and body) in a code block, as the last text with the question. No question with ` --yes` on the prompt (a landing request from Selo Ops) or under `land: auto` (`node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs`: `SELO_MERGE=auto`, or `SELO_MODE=auto` while it is absent; autonomous mode is no yes): straight to step 2. Several names are chained: each is checked against what the ones before it would leave.
2. On the yes: the same command with `--yes`. Each result reported; a `kept: …` worktree and a pruned entry said, not an error.
3. A non-zero exit is handled as step 4's exit codes say (`3`: `landing.mjs resync {worktree}`, its conflicts resolved in the worktree and `git -C {worktree path} add`ed, `spec-check --renumber` on each sheet with duplicates, `resync` again with a `--note`, then `land` again, the names after it going on; `4`, `5`, `6`, `1`: stop, the reason said).

The done footer gives each landed commit `· merged into {its base branch} · not pushed`.

## Mockup step

` --mockup` alone, before the lane is placed. The mockup needs the person's eye in both modes: its loop is asked in an autonomous run too.

- **Interactive:** call the `selo-flow:mockup` skill with the Skill tool (the request as its args, ` --worktree {name}` when given) and follow it: its loop, its validation. At its step 6, no footer and no `Next:` line: say the file in one line and go on with the lane, ` --mockup {file}` added.
- **Autonomous:** `rules-orchestrator.md`, **Mockup step**.

A behaviour question the drawing raised is passed on with the request to the lane's first step, which settles it (a Business decision).

## Interactive mode

1. **Place the request**, as `rules.md` **Three lanes** says, from what this session reads itself (no `Explore` subagent: the lane reads the same files right after): the manifest, the page specs and domain sheets the request touches, any new page or entity it needs, its size.
2. **Say the lane** in one line: the lane, its exact prompt (`/selo-flow:fastlane {request}`, `/selo-flow:blueprint {request}`, `/selo-flow:build {blueprint}`), and why. Having typed `/selo-flow:pilot` is the yes on the lane, and on the fastlane's five-line approach too: no question, no wait.
3. **Run the lane**: call its skill with the Skill tool (`selo-flow:fastlane`, `selo-flow:blueprint` or `selo-flow:build`, the prompt of step 2 as its args, plus ` --mockup {file}`, ` --single-commit`, ` --no-browser`, ` --model {model}` (not to `blueprint`), ` --force-review` and ` --code-review` (from ` --review` and ` --code-review`, not to `blueprint`) and ` --worktree {name}` when given), never by reading its `SKILL.md` alone: Selo Ops sees the lane through that call. Then follow it as if the person had typed that prompt: its questions, its yeses (the blueprint's one yes, the fastlane's commit yes on `baseBranch`), its registered landing in a worktree, its done footer and `Next:` lines.

The blueprint lane stops at the blueprint's commit, as `/selo-flow:blueprint` does: its footer gives `/selo-flow:pilot {file}` as the next step; pilot does not chain the build. A fastlane that stops because the change needs a blueprint: say so in one line, then call `selo-flow:blueprint` on the same request (with its ` --mockup {file}` and ` --worktree {name}`).

## Autonomous mode

`${CLAUDE_PLUGIN_ROOT}/reference/rules-orchestrator.md`: the orchestrator, its prerequisites, lane choice, business questions, pipeline, worktree landing, report and stop.

---
name: fastlane
description: "Implement a development request directly (feature, change, bug fix) on one page and every component behind it, no blueprint: test-first, spec delta in the same commit, one review, the suites and the browser test at the end. Use for a fix or a change of one page, about 300 lines or less; a new page or entity, or several pages, goes to the blueprint."
argument-hint: "{request} | guided {list file}: {message} [--iterate] [--mockup {file}] [--single-commit] [--no-browser] [--model {model}] [--effort {level}] [--guided-review] [--worktree [{name}]] [--questions {none|unforeseen|business|all}] [--review {findings | none}] [--browser {gaps | none}]"
---

# Fastlane

Read `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` first, and `rules-ops.md` when you talk to the person, `rules-worktree.md` on a branch other than `baseBranch` or with ` --worktree`, `rules-single-commit.md` with ` --single-commit` or ` --guided-review` (or the person's `SELO_SINGLE_COMMIT=on`), `rules-run.md` for the browser test and ` --iterate`, `rules-autonomous.md` with ` --questions`, `rules-guided-review.md` with ` --guided-review` or `guided`, `rules-landing.md` at step 12 (all in `reference/`), and `iterate.md` beside this file with ` --iterate`. Then the manifest: the `stages` order, each component's `layers`, `commands` (`build`, `test`, `lint`, `prepare`, `handoff`, `integration_tests`, `demo`, `serve`), `handoff` file, `url`, `serveUrl`, `demoUrl`.

## Input

`/selo-flow:fastlane {request}`, of any size, optionally ending with ` --iterate` (**Iterate mode**), ` --mockup .planning/mockups/{file}`, ` --single-commit`, ` --no-browser`, ` --model {model}`, ` --effort {level}`, ` --guided-review` (**Guided review**), ` --worktree [{name}]`, ` --review {findings | none}` and ` --browser {gaps | none}` (from `pilot`, `rules-orchestrator.md`, **Pipeline**) or ` --questions {none|unforeseen|business|all}` (**Autonomous mode**), combined in that order (`pilot` sends ` --mockup {file} --single-commit --worktree {name} --questions none`; ` --questions all` is no option). A ` --step-by-step` prompt: the option is gone, `rules.md` **Arguments**.

- **One commit** (` --single-commit`, implied by ` --guided-review`, or the person's `singleCommit: on`, `node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs`, never guessed): `rules-single-commit.md`; steps 3, 11 and 12 change as it says.
- **A guided review taken up after the work**, `guided {list file}: {message}`, sent by Selo Ops: `rules-guided-review.md`, **After the work**, read now, in place of **Stages** and **Workflow**. Only when a path ending in `.json` and a colon follow the word: a request that merely starts with the word « guided » is a request.
- **A blueprint** `.planning/blueprints/{file}`: this skill does not build it; give `/selo-flow:pilot {file}` instead.
- **A worktree** (` --worktree [{name}]`): `rules-worktree.md` **Choosing the checkout**, before step 1.
- **A mockup** (` --mockup {file}`, from `/selo-flow:mockup`): read it at step 2 and build to it; a missing file: say so and stop, naming the worktrees that hold it (`rules-worktree.md`, **The worktree follows the work**); it is committed with the front's component when it is not yet, and the browser test compares the page with it.
- **A request:** never send the person to plan first unless they ask. Before coding, state the commit subject of each component touched. When the request touches several components and the person is here, post a five-line approach first (page, components and files, contract changes, tests, subjects) and wait for their ok; run by an interactive `pilot`, its yes on the lane covers it: no wait. Ask only when the answer changes the result (a business rule, a contract, the scope); never guess.

## Stages

One stage per component touched, in `stages` order, chained in this session. The commits wait until steps 7 to 9 have run, then one commit per component. A stage with a `handoff` runs its `commands.handoff` before the next stage runs its `prepare`. The last component's stage also runs steps 7 to 9.

A change that turns out to need a new page or entity, or a second page, stops before any commit and says so (`rules.md`, **Three lanes**): `/selo-flow:blueprint {same request}` (from `pilot`, the blueprint lane on the same request).

Marks (`rules-ops.md`, **Marks**): step 3 `bootstrap`, step 5 `tests` then `code`, step 8 `suites`; the first mark names the page. Review, try and commit are marked from the events.

## Workflow

1. **Resume.** `git status`, `git log`. Uncommitted changes of this request after an interrupted session are part of the work; files you cannot attribute belong to another session.
2. **Explore** the page's code and follow its patterns, the component's `CLAUDE.md` and `.claude/rules/`. Before writing, list every place the change must reach: callers, tests, fakers and seeders, persistence configuration, contracts and mappers, translation keys, exports, generated clients. Keep the list of files this work writes: the commits name them. In **Autonomous mode**, an estimate over about 300 lines or several pages stops here, before any code (`rules.md`, **The size**).
3. **Spec.** A page stub the request touches is bootstrapped first (`rules.md`, **A spec written from code**, its commit and its exceptions), from the code read at step 2 (an `Explore` subagent for a large page), shown with its message in a code block, before any code; a reading the person corrects is fixed with targeted edits before that yes. Then edit the page or domain spec yourself (`rules.md`, **The spec follows the code**); each commit's `Spec:` line names each file.
4. **Prepare.** Run the component's `commands.prepare` when it has one (e.g. regenerate a client from the handoff file), without starting a server.
5. **Implement layer by layer**, in the component's `layers` order, tests before the code (`rules.md`, **Writing code**, **Tests first, every edge**: every state transition and every absent or replayed input gets a test), following the component's testing conventions. A bug fix gets a test that reproduces it. A component whose `CLAUDE.md` says it has no unit tests gets none. While iterating, run only the relevant tests (the `test` command narrowed as the component's `CLAUDE.md` shows), never the full suite. Build after each layer.
6. **Verify the stage**, through `runner`, reading its errors with `file:line`:
   - `build` with zero errors and zero warnings;
   - `test` narrowed to this work's tests (as the component's `CLAUDE.md` shows); the full suite runs once, at step 8 (`rules.md`, **Subagents**);
   - `lint` on the files this stage wrote or modified only (generated files excluded, `{files}` placeholder), never the whole component; fix those files only.

   Fix and re-run until green; a failure outside this work's files follows `rules.md` **Where commits go**. Before investigating a failure, check **Known failing tests** in `.claude/rules/memory.md`: a test listed there is not yours, mention it in the report. A failure you prove pre-existing goes on that list.
7. **Review, on the last stage.** Run the `reviewer` on the whole work (` --model {model}`, ` --effort {level}`: `rules.md`, **A model or an effort the person asks for a review**): its uncommitted files (and, in a worktree, `{baseBranch}..HEAD`). Fix the findings you agree with, then re-run step 6 for each component the fixes changed. List the others with the reason. Without the Agent tool (a subagent of an autonomous `pilot`): skip it and steps 8 and 9, say so, and stop as **Autonomous mode** says.
8. **Full suites, on the last stage.** The full `test` of every component touched, through `runner`; after the review's fixes, only those the fixes changed.
9. **Browser test, on the last stage**, when a front the work changed has a `url`: `rules-run.md` **The browser test** (proportionate, a fresh `… try` subagent, at most 3 screenshots, the gaps only; with a mockup, compared with it). Fix the gaps, then re-run step 6, at most two rounds; what still fails is reported. ` --no-browser` skips it: `not run (no browser)` in the report.
10. **Integration tests are never run** unless the person asks, naming them, in this session: give the `integration_tests` command filtered on the page (`{filter}`).
11. **Commit** (with ` --guided-review`, once the person finished it: **Guided review**), one per component (`rules.md`, **Where commits go**), naming the files: code, tests, the spec delta, the handoff file or the regenerated client, the mockup (with the front's component), and in the last commit the work's changelog entry (`rules.md`, **The changelog**; in a worktree under changelog fragments, its fragment `.planning/changelog.d/{worktree}.md`, never `changelog.md`), shown with the messages. Message: the announced subject (`{type}({page}): {summary}`, `{type}({page}): {component} — {summary}` when several components), and in the body, as the message style allows (`rules.md`, **Commits**), the Business decisions, the Technical defaults and the `Spec:` line, checked with `spec-check {slug} --cite "…"` first. Review fixes in a component already committed go in their own commit, `fix({page}): review — {summary}`, with its own `Spec:` line. On `baseBranch`, read `node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs` (never guess it): unless its `commit` is `auto`, show every commit's message in a code block and commit them all on the person's one yes; an unasked spec delta is asked in that same question. With `commit: auto`, commit without showing the messages; an unasked spec delta is still asked (one grouped question) before this commit, never after. In a worktree the commits go on its branch without a question.
12. **Worktree.** On a branch other than `baseBranch`, the fastlane ends with `rules-landing.md` **The landing** steps 1 and 3 (no delta to merge; its changelog entry on `landing.mjs add`): no question, no step-4 command.
13. **Report and stop** (`rules.md`, **End of turn**: the answer first, at most 5 lines), then the details: the tests written, the verify results, the review findings (fixed and open), the spec delta, the browser-test result, the integration-test command (with ` --questions`, no details: the Business decisions as a list of at most five, the rest in the commit body, or listed here under a shorter message style: `rules.md`, **Commits**); then the commit blocks or the footer. Next prompt: `/selo-flow:pilot fix {the open findings}` when findings stay open on `baseBranch` (`rules-ops.md`, **A prompt that fixes a review's findings**); none otherwise, nor in a worktree (its open findings stay listed in the report).

## Iterate mode

The prompt ends with ` --iterate`: `${CLAUDE_PLUGIN_ROOT}/skills/fastlane/iterate.md`, read now, says how.

## Guided review

The prompt has ` --guided-review`: `rules-guided-review.md`, read now. Steps 1 to 10 run as with ` --single-commit`, no plan to validate beyond step 2's approach; then, between steps 10 and 11, the guided review of every component's files: the list written, the mark, the turn ended. Step 11 runs only on the person's word, with its own commit yes as it says.

## Autonomous mode

The prompt ends with ` --questions none|unforeseen|business` (sent by `pilot`): `rules-autonomous.md`, plus:

- No approach to validate. An exploration estimating more than about 300 lines or several pages, a forced ` --fastlane` included, stops before any code, nothing written: the report's first line says `blueprint lane: {estimate, pages}`, for `pilot` to switch (`rules-orchestrator.md`, **Fastlane**). A page stub's bootstrap follows `rules.md` **A spec written from code** (its autonomous exception), listed in the report.
- **Without the Agent tool** (a subagent of `pilot`), the work stops after step 6 of the last stage, before steps 7 to 9 and before any squash: `pilot` runs the review and the browser test, sends the findings and the gaps back to this same subagent, which fixes them with its context, re-runs step 6, runs step 8 (the full suites of every component touched, since step 6 runs only the work's tests), then runs step 11, and step 12 once. When its fixes changed a front, it stops again with the scenarios they touch, and `pilot` re-spawns the browser test (at most two rounds). A fresh run given ` --review {findings | none} --browser {gaps | none}` (`pilot` without SendMessage, or after a diff over about 300 lines, with the work's list of files) is that same fix pass: it reads the work's uncommitted files (those of the list given), fixes, re-runs step 6, runs step 8, and goes on to step 11, never stopping for a new review. With ` --guided-review`, either one stops before step 11, its list file written, never marking (`rules-orchestrator.md`, **Guided review**); given the person's reply, it does what **The replies** says.
- Step 11 on `baseBranch` reads the person's settings as above, whatever the questions: with `commit: auto` it commits with no yes; otherwise (`SELO_MODE=manual`) it commits nothing and stops ready to commit: each commit's message in a code block and the files it names, the unasked spec delta applied and listed (never asked), for `pilot` to show and commit on the person's yes (`rules-orchestrator.md`, **Fastlane**). Run in the person's own session (it has the Agent tool: not a subagent of `pilot`), it asks that one yes itself, as step 11 does.
- An ambiguity or an unasked spec delta is settled without asking and recorded in the commit body (as the message style allows: `rules.md`, **Commits**) and the report (Business decisions or Technical defaults). One with no defensible answer stops the work, nothing committed; with `unforeseen` or `business`, an unforeseen business choice (two incompatible behaviours, a business rule of the page put in question) stops it, nothing committed, the report's first line giving the question with its options.
- Review findings not fixed are listed as open, never asked. Integration tests are never run.
- The report (`rules.md`, **Subagents**: at most 10 lines, caveman) lists the Business decisions first, then what is left open; no next prompt (`pilot` gives it). After step 6, its diff size in lines and its list of files follow, not counted: `pilot` picks the fix pass's subagent from them.

## Rules

- Write the code as `rules.md` **Writing code** says.
- Save an image the person shares as `planning.md`'s **Images** says.

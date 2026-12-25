---
name: try
description: "Test a front component in a browser on this worktree's slot, its demo (else its dev servers) started and stopped around the test, signed in with the local test accounts, a mockup compared when there is one. Use to test, check, try, click through or reproduce something locally, see what a profile sees, or manage the local test accounts."
argument-hint: "[component] [what to test] [--worktree {name}]"
---

# Test in the browser

First run `node ${CLAUDE_PLUGIN_ROOT}/scripts/context.mjs tester` (with ` --worktree`, once in the worktree): the checkout, its slot, each front's `url`, `demo` and `serve`. Then read, in one message, `${CLAUDE_PLUGIN_ROOT}/reference/rules.md` and `rules-run.md`, plus `rules-worktree.md` with ` --worktree`, `rules-ops.md` when the turn ends with the person. The prompt may name the component (`/selo-flow:try {component} …`); the component to test is the one named, else the only component with a `url`; ask when several have one. ` --worktree {name}` at the end (`rules-worktree.md`, **Choosing the checkout**): the test then runs on that worktree's slot. Read its `CLAUDE.md`: how it and its backend run locally (the "Local run" section, when the manifest has no `demo` or `serve` command), what the local database is and how to read it (a read-only query command, if any).

## Accounts

The component's `logins` file (default `.claude/local/test-logins.md`, git-ignored: it holds local passwords) lists the local test accounts, one per profile:

```markdown
| Profile | Login | Password | Notes |
|---|---|---|---|
| admin | admin@local | … | sees everything |
| restricted | user@local | … | one scope only |
```

- No file: say so, propose to create it from the person's accounts, and write it as they give them. Never invent credentials, never put them in a commit.
- "Add / change / remove / list the test accounts": edit the file and stop.

## Procedure

1. **Scenarios.** From the request, the blueprint's `browser:` line or the spec ids given, list the scenarios to run (profile, steps, expected result), in `language.chat`, and run them without waiting unless the request is ambiguous.
2. **The instance's turn**, on a project with one instance of its app, unless you are a subagent (the session that started you claimed it): `rules-run.md`, **The one instance**, before any start. `waiting`: end the turn there; `held`: ask the person.
3. **Start on the slot** (`rules-run.md`, **Running the app**): from the root, `node ${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs {component} --demo --wait 600` as a background command (the session's background-command tool, never a blocking call), keeping its output. It starts the tested component and those it `needs`, in `stages` order, on this worktree's slot: their demo when every one of them has `commands.demo` (seeded data, its own ports), else their dev servers (`commands.serve`), which a `no demo for …` line says (suggest adding `commands.demo` in the report). Wait for its `SELO_RUN {json}` line with the session's wait or monitor tool, for up to about 2 minutes, or, once its `waiting up to` line shows (the demo busy), up to the `--wait` time plus about 2 minutes: the slot, the mode, each component's url and whether this call `started` it.
   - **Exit code 3**: the slot's demo served another session for the whole `--wait` (the script retries by itself, never a polling loop here): stop the skill and say so. With `The fixed ports are held by …` or `The only instance of the app is taken by …`: never waited for here, stop the skill and return that message (typed alone: step 2 again).
   - **Another error** (a component that exits or stays silent, a taken port, a missing `port`): report its output and stop. A component with no `serve` or `demo` command is not started by the script: when the tested front has none, start it as its `CLAUDE.md` "Local run" says (with the steps it says come first), else give what is known and ask the person to start it.
   - On `baseBranch` the run serves the shared checkout: list the files other sessions left uncommitted (`git status`), the report names them.
4. **Browser.** Check the session's browser once (Claude in Chrome or the built-in browser, one call that lists its tabs); none connected, `node ${CLAUDE_PLUGIN_ROOT}/scripts/browser.mjs` does the whole test (`rules-run.md`, **Without the extension**), never a driver written for it. With the session's browser: always open a new tab on the tested component's url from the `SELO_RUN` line before any action, never act on or retry on a browser-internal tab (`rules-run.md`, **In the browser**); sign in with the scenario's account, follow the steps, read the page. At most 3 screenshots in all, the mockup comparison's included, at the expected results that matter most; run as a lane's browser test (a subagent described `… try`), return only the gaps found, never an image (`rules-run.md`, **The browser test**). Sign out between profiles.
5. **Database check**, when the scenario says what a UI action saved and the component's `CLAUDE.md` gives a read-only query command for the database the run uses. Never write to the database.
6. **Mockup**, before the stop. When a mockup covers the tested page (a blueprint's `## Mockup`, from `build` or the blueprint named; a fastlane's ` --mockup {file}`): read the mockup as a file (an HTML one as its source, never opened in the browser nor screenshotted); take a screenshot of the page at the mockup's width (within the cap) and say how it differs from the mockup (layout, spacing, colours, missing or extra elements), in the report.
7. **Stop** what this skill started, once the scenarios are done, pass or fail: `browser.mjs close` when it was used, then `node ${CLAUDE_PLUGIN_ROOT}/scripts/run.mjs --stop {each component the SELO_RUN line marks started}`, with `--demo` when its mode is `demo`. A component found running (`started: false`) belongs to someone else: never stop it. Nor a service (`services` in the line), even one it started: it is shared by every worktree. Then `instance.mjs release` when step 2 claimed the instance.
8. **Report**: the slot, demo or dev servers, those started and stopped, the foreign uncommitted files the run served, the mockup comparison, then per scenario: passed / failed, what was seen, the screenshot, the console errors if any. A failure gets the likely cause from the code when it is clear, as uncertain otherwise. Do not fix anything in this skill: the calling skill (`fastlane`) does, or the next prompt is `/selo-flow:fastlane fix {failure}`.
9. When called from `build` or `fastlane` and every scenario passed, tell it so it ticks `Browser test` (the blueprint's Progress; the fastlane says it in its report).

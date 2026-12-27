# Cheat sheet

Sessions open at the project's root (or at a worktree of it) with the plugin loaded. Skills carry the plugin's prefix: `/selo-flow:…`. Subcommands are plain words after the command (`/selo-flow:setup update`, `/selo-flow:run web demo`); options are `--{name}` at the end (`/selo-flow:pilot {request} --fastlane --questions none`); typing `/selo-flow:` shows each command's arguments. Every rule lives in `reference/rules.md` and the topic files it lists (`rules-worktree.md`, `rules-run.md`…); this page lists the commands.

## Which path?

| I want to… | Do this |
|---|---|
| Set up the project | `/selo-flow:setup` (a front that already has code: its routes scanned, one page stub each) |
| Set up a team repository with nothing of selo in its history | `/selo-flow:setup detached`: selo's files in its folder of the person's vault (else `.selo/`, a private companion repository); the project's commits carry the code only (`rules-detached.md`) |
| Bring the project up to date with the plugin | `/selo-flow:setup update` |
| Write the specs of existing pages from their code | `/selo-flow:setup specs` (every page stub), `/selo-flow:setup specs {page …}` (those): one yes, one commit |
| Give a front a skin, or switch it | `/selo-flow:setup skin {component} {skin}`, then a blueprint to apply it to existing screens |
| Ask a question, or fix a spec's wording | Just ask. No skill. |
| See a change before it is coded | `/selo-flow:mockup {request}`: a static mockup on the front's skin, iterated until you validate it; then `/selo-flow:pilot {request} --mockup {file}`, which picks the lane (or that lane's command, `--mockup {file}` at its end). In one session: `/selo-flow:pilot {request} --mockup`, which draws it, then builds it once you validate |
| Change something on one page (a new business rule of that page included), fix a bug | `/selo-flow:fastlane {request}` |
| Let selo pick the lane, and still validate | `/selo-flow:pilot {request}`: the lane said in one line, then run here with its own questions (or `{blueprint}` to resume its build) |
| Have a free sentence routed to its lane | `"SELO_ROUTING": "on"` in your `~/.claude/settings.json` (below): a free change request runs `/selo-flow:pilot`; a new session after the change |
| Try changes one by one on the running app, commit once at the end | `/selo-flow:fastlane {request} --iterate`: no test, review or commit until « on valide » |
| A new page or entity, several pages, beyond about 300 lines of code | `/selo-flow:blueprint {request}`, then `/selo-flow:build {blueprint}` |
| Let it choose the lane and do everything, no question | `"SELO_QUESTIONS": "none"` in your settings (below): every `pilot` run is autonomous; or `/selo-flow:pilot {request} --questions none` (Selo Ops' « Autonome » box; `--questions unforeseen` (« Imprévus ») asks only an unforeseen business choice met mid-run; `--questions business` asks the business questions first, then as `unforeseen`; `{blueprint}` to resume); the approvals are `SELO_COMMITS` and `SELO_MODE`; ` --mockup` alone, ` --mockup {file}`, ` --fastlane`, ` --blueprint`, ` --until-blueprint`, ` --no-browser`, ` --worktree [{name}]` |
| Read the code file by file before it is committed | ` --guided-review` on `pilot`, `fastlane` or `build`: the session develops, tests and is reviewed alone, then waits; you validate, edit or comment each file in Selo Ops, and it commits once, on your word (` --step-by-step` is gone) |
| Read it file by file once the work is finished, merged or not | « Lancer une relecture guidée » in Selo Ops, which sends the corrections itself: `/selo-flow:fastlane guided {list file}: {message}`, never typed by hand |
| Commit the work once, at its end | ` --single-commit` on `build`, `fastlane` or `pilot`, or `"SELO_SINGLE_COMMIT": "on"` in your settings (below) |
| Land a worktree's registered work on the base branch | `/selo-flow:pilot land {worktree…}` in the base checkout: what would land shown (several names chained, each checked against the ones before, and built on the base branch when it moved: a work that no longer compiles there does not land, exit 8), landed on your yes (none with ` --yes`, as a landing request from Selo Ops sends it, or `SELO_MODE=auto`) |
| Bring a worktree's branch up to the base branch and squash it again (a landing's conflict, exit 3) | `node {selo-flow}/scripts/landing.mjs resync {worktree} [--note "…"]` from the base checkout; a conflict: resolved in the worktree, `git -C {worktree} add`, then `resync` again; duplicate spec ids first: `node {selo-flow}/scripts/spec-check.mjs --renumber {worktree path}/{file of duplicates}` |
| End a work in its worktree: the base branch merged, the delta checked, the branch squashed, the landing registered (never landed) | `node {selo-flow}/scripts/landing.mjs finish {worktree path} --message {file} [--blueprint {file}] [--changelog "…"]`; exit 7 prints what is left (suites to run again, a delta to apply), exit 3 a conflict: done, then the same call again |
| Test a registered branch in the main checkout before its landing (Selo Ops' « File de test » does it on your clicks) | `node {selo-flow}/scripts/landing.mjs test {worktree}` from the main checkout (its worktree freed, the branch updated with the base branch), then `untest {worktree}` (`--abort`: an update not finished undone); `free` and `restore {worktree}` remove its worktree and make it again, the branch kept |
| See where a work stands (settings, checkout, first open line of a blueprint, next ids, uncommitted files), or read one zone or rule of a sheet | `node {selo-flow}/scripts/context.mjs implementer [{blueprint} \| {sheet}…]`; `node {selo-flow}/scripts/spec-check.mjs {sheet} --read "{zone \| ids}"` |
| Drop the landing entries nothing will land (branch gone, work already landed) | `node {selo-flow}/scripts/landing.mjs prune` (`land` runs it first) |
| Run a command in a worktree, new or existing | ` --worktree` (a new one) or ` --worktree {name}` at the end of the prompt, before ` --questions` (below, "Worktrees") |
| Review recent work, a range, files | `/selo-flow:review` (or `/selo-flow:review {range or files}`); on another model than your reviewer role's, for this review only: ` --model {model}` (« en fable »); with another effort: ` --effort {low|medium|high|xhigh|max}` (« en effort max »); both also on `fastlane`, `build` and `pilot` for their review |
| Review a blueprint before building it, or a built one | `/selo-flow:review blueprint {blueprint}`, `/selo-flow:review {blueprint}` |
| Check a page or domain sheet against the code | `/selo-flow:review {slug}` (lists its open blueprints too) |
| Settle open decisions first | `/selo-flow:grill {request}` |
| Click through a front | `/selo-flow:try {component} …` (its demo, else its dev servers, on this worktree's slot, started and stopped by the skill); in Claude in Chrome or the built-in browser, else in a headless Edge or Chrome of its own (`node {selo-flow}/scripts/browser.mjs --help`) |
| Start the app, get its URLs | `/selo-flow:run` (`{component}`, `demo`, `stop`): this worktree's slot, ports + 10 per slot, the services it needs first; outside a session `node selo-run.mjs` (`npm run app` with `react-express`) |

## The flow

```mermaid
flowchart TD
    request([Request])
    lane{A fix, or one page, any of its components,<br/>no new page or entity, about 300 lines or less?}
    request --> lane
    lane -- "yes" --> fast["/selo-flow:fastlane {request}<br/><i>code test-first, spec delta in the same commit</i>"]
    lane -- "no" --> bp["/selo-flow:blueprint {request}<br/><i>grill, delta + decisions + stages, ONE yes, one commit</i>"]
    bp --> build["/selo-flow:build {blueprint}<br/><i>stages chained, one commit each, Spec: pending</i>"]
    fast --> end1["Review, full suites, browser test,<br/>started together, then one pass of fixes"]
    build --> end1
    end1 --> where{Branch?}
    where -- "base branch" --> done["Commits on the base branch<br/><i>a blueprint: delta merged, docs(name): spec merged</i><br/><i>the changelog entry in the last commit</i>"]
    where -- "worktree" --> land["landing.mjs finish: delta merged, branch<br/>squashed into ONE commit, landing registered;<br/>a session in the base checkout lands it<br/>on your yes, then removes the worktree"]
    done --> push([A human pushes])
    land --> push
```

`/selo-flow:pilot` picks the lane and runs it here, with that lane's questions; with ` --questions none` it runs it with no question (each step a fresh subagent: a build one per stage, then the review, the full suites and the browser test side by side and one run that fixes, ticks and merges; a fastlane estimated over about 300 lines or several pages, forced or not, moves to the blueprint lane before any code, and its fixes come from a fresh subagent, unless the first one ended under 5 minutes ago and holds under 60,000 tokens; ` --questions unforeseen`: a step stops to ask only an unforeseen business choice; ` --questions business`: the business questions first, then the same), and in a worktree ends with its branch squashed and its landing registered. A fastlane that meets a new page or entity, or a second page, stops before its commit and proposes `/selo-flow:blueprint {same request}`; a new rule of its own page goes in its spec delta.

## Fastlane

```
/selo-flow:fastlane Show the due date in red once it has passed
```

The page's code is read, then each component touched: tests first, build + the work's tests + lint, the page or domain spec delta. On the last one, started together (in a worktree, once the work is committed and the base branch merged in): the review of the whole work, the full suites, the browser test (none without a front change, one scenario for a small UI change, two fix rounds at most). Then one commit per component, each with its `Spec:` line (` --single-commit`: one commit for the whole work, the bootstrap folded in). A page still a stub (`Status: to bootstrap`) first gets the spec of what it does today, on your yes, in its own commit (`docs({page}): bootstrap spec`); a blueprint does the same before its delta.

## Mockup and iterate

- `/selo-flow:mockup {request}` → `.planning/mockups/{date}-{name}.html`, one self-contained file (the skin's tokens and recipes inlined), one plate per state and width, shown as an Artifact or in the browser pane. Each turn ends on `Autre chose, ou on valide ?`. Validated, it gets `<meta name="selo:mockup" content="validated">` beside its `<title>` (removed while `revise` iterates it again) and stays uncommitted: the lane given ` --mockup {file}` (or `/selo-flow:pilot {request} --mockup {file}`) commits it with its work and its browser test compares the page with it. Selo Ops lists the uncommitted mockups that carry the meta.
- In a worktree (`/selo-flow:mockup {request} --worktree`, or a session opened there), the validated file is committed on the branch at once, and its `Next:` line carries ` --worktree {name}` so the build lands there.
- `/selo-flow:fastlane {request} --iterate`: on the base branch it asks first whether to move to a worktree (not with ` --worktree` on the prompt). The app runs on the slot; each turn one change, built, no test, review or commit. « On valide »: the spec delta from the final state, the tests, the review, the full suites, the browser test, then the commits on one yes.
- Both need you. Iterate never runs in autonomous mode. A validated mockup can be built in it: `/selo-flow:pilot {request} --mockup {file} --questions none`; with ` --mockup` alone, `pilot` has it drawn first (in autonomous mode by a subagent: the session shows it and carries your changes), asks `Autre chose, ou on valide ?` each turn, then builds it.

## Blueprint lane

1. `/selo-flow:blueprint {request}` → `.planning/blueprints/{date}-{name}.md`: a short grill, then one screen: the spec delta, Business decisions, Technical defaults, stages (their commit subjects, the files each opens first), tests, Progress.
2. Read the delta and the stage subjects, say **yes**: one commit. The page and domain specs are untouched.
3. `/selo-flow:build {blueprint}`: every stage chained, one commit each (`Spec: pending (…)`), each verified by its build, lint and targeted tests (the full suites run once, at the end, beside the review, then only for a component changed since; a build, test or lint command's output reaches the agent filtered, through `runner` or `scripts/quiet.mjs`, a full suite detached then waited for with its `--detach` and `--wait`), the decisions it takes under `### Decided during build`, then the review, the full suites and the browser test, together, and the delta merged into `.planning/pages/` and `.planning/domain/` (`docs({name}): spec merged`). ` --stage N` runs one stage; ` --no-browser` skips the browser test. ` --single-commit` (or your `SELO_SINGLE_COMMIT=on`): no stage commit, each stage ticks its Progress line, with its files on the base branch (in a worktree, `git status` is the list), and the work is committed once, after the merge, with the merged `Spec:` line (the work's files stay dirty meanwhile: on the base branch another session touching them waits, then stops; a worktree suits it better).
4. In a worktree (a branch other than the base branch): the build merges the base branch before its review and its suites, then, with `landing.mjs finish`, merges the delta, squashes its branch into one commit and registers its landing (`{git-common-dir}/selo/landings/{name}.json`, `scripts/landing.mjs`; `landing.mjs show {name}` reads it), with no question and no commands to copy. A session started in the base checkout lands it with `/selo-flow:pilot land {name}` (a landing request from Selo Ops sends `/selo-flow:pilot land {name} --yes`; a worktree session cannot run git there): `scripts/landing.mjs land` prunes the stale entries, checks the branch, the files, the merge, duplicate spec ids and the changelog fragment, shows what would land, and on your yes squash-merges it (folding its changelog fragment under `changelog: fragments`, running the `land` command of each component it touches, a version bump for instance, in the same commit), removes the worktree and its branch and deletes the entry; a conflict is resolved in the worktree through `landing.mjs resync` (duplicate ids: `spec-check --renumber`), technical choices alone, a business choice asked. A blueprint committed there is found there: its `Next:` line carries ` --worktree {name}`.

## Pilot

```
/selo-flow:pilot Add a due date to todos
```

The session places the request (a fix, or one page with every component behind it, its FRs and BRs new or changed, no new page or entity, about 300 lines of code or less: the fastlane; else the blueprint), says the lane and its prompt in one line, then runs it here: the blueprint's grill and one yes, or the fastlane's commit yes. Typing `/selo-flow:pilot` is the yes on the lane. To force a lane, type that lane's command. ` --mockup .planning/mockups/{file}`: built from a validated mockup, passed to the lane picked; a file without the validated meta stops. ` --single-commit` (or your `SELO_SINGLE_COMMIT=on`) is passed to every step: the work is committed once, at its end.

` --questions none` (Selo Ops' « Autonome » box; your `SELO_QUESTIONS` stands for it on every `pilot` run without the option): every question takes its recommended answer, listed as Business decisions (at most five, first in the report) and Technical defaults. ` --questions unforeseen` (« Imprévus »): no question at the start, as with `none`, but a step that meets an unforeseen business choice stops to ask you, then runs again with your answer. ` --questions business`: `unforeseen` plus the grill: it asks you the business questions first, here; then the same, technical choices taken alone. ` --questions all` (the default): interactive. The questions never touch the approvals: under `SELO_COMMITS=ask` a fastlane's commits still wait for your yes, relayed by the session. Needs the `auto` or `acceptEdits` permission mode with the components' commands allowed. Stops on a real blocker only, and after the blueprint of a new UX feature whose product choices the request left open (no decisions stated, no mockup): you check its decisions first; `/selo-flow:pilot {blueprint} --questions {none|unforeseen|business}` (the run's value) resumes at its Progress. Its steps pass the review's findings and the browser test's gaps on as ` --review {findings | none}` and ` --browser {gaps | none}` (on `build` and `fastlane`, written by `pilot`, never typed); the browser test runs in a subagent of its own, at most 3 screenshots.

## Worktrees

```
/selo-flow:pilot Add a due date to todos --worktree             a new worktree, named from the request
/selo-flow:pilot .planning/blueprints/2026-10-21-due-date.md --worktree due-date   an existing one
/selo-flow:try web --worktree due-date
```

Without ` --worktree`, a command runs where the session was opened: the branch there decides between the base branch (commits as you go) and the worktree variant (commits on its branch, one squashed landing on your yes). With it (last option before ` --questions`), the session enters the worktree before anything else and stays there: a new one when no name is given (`pilot`, `fastlane`, `blueprint`, `build`, `mockup`: named from the request or the blueprint), else the existing one of that name (its folder's last segment, or its branch; `review`, `try` and `run` take a name only), created under that name when none exists. It says so in one line: `Worktree {name} · branch {branch} · slot {n}` (the slot its last run took, `no slot yet` before the first). A step that ends in a worktree writes ` --worktree {name}` into its `Next:` lines and names the worktree and its slot in their summary, so the next step runs there from any session; a mockup or a blueprint committed there is found there only, and a lane that misses one says which worktree holds it.

## Your settings

Yours, not the project's, in the `env` block of `~/.claude/settings.json`; a new session after a change:

```json
{
  "env": {
    "SELO_ROUTING": "on",
    "SELO_COMMITS": "auto",
    "SELO_WORKTREE": "always",
    "SELO_QUESTIONS": "business",
    "SELO_SINGLE_COMMIT": "on",
    "SELO_COMMIT_MESSAGE": "short",
    "SELO_MODELS": "lean",
    "SELO_MODEL_REVIEWER": "fable",
    "SELO_EFFORT_PLANNER": "high"
  }
}
```

- `SELO_ROUTING=on`: a free sentence asking to change the application runs `/selo-flow:pilot` on it; a continuation, an answer or a question passes untouched.
- `SELO_COMMITS`, a fastlane's commits on the base branch: `ask` (default) your yes; `auto` none.
- `SELO_MERGE`, the landings: `ask` (default) you start them; `auto` Selo Ops lands by itself a registered work that nothing holds. A landing you start in a session still asks your yes under it.
- `SELO_MODE`, the former key of both, read while the new one is absent: `manual` (default) asks your yes on the commits and on a landing; `supervised` commits without asking; `auto` asks neither, unless `SELO_MERGE=ask` (the landing made by the session in the base checkout that lands it, shown once made; a moved branch, a dirty file in the main checkout or a suite still red after a conflict's fix stops it, a conflict's business choice is still asked). A landing request from Selo Ops carries your yes (` --yes`). The iterate mode's « on valide » always asks its yes; a blueprint asks its yes, its build's commits never.
- `SELO_QUESTIONS`, the questions, the default of `pilot`'s ` --questions`: `all` (default) interactive; `business` the business questions asked first, then as `unforeseen`; `unforeseen` no question at the start, each step a fresh subagent that asks nothing unless it meets an unforeseen business choice; `none` no question (a mockup's loop aside). Needs the `auto` or `acceptEdits` permission mode unless `all`. To get the questions once, type the lane's command (`/selo-flow:fastlane`, `/selo-flow:blueprint`) or ` --questions all`.
- `SELO_SINGLE_COMMIT=on`: the default of ` --single-commit` on `build`, `fastlane` and `pilot`: the work committed once, at its end, the spec delta merged; off (default) or absent: one commit per stage or component, then a worktree's squash. The approvals do not change. On the base branch the work's files stay dirty until that commit: another session touching them waits, then stops; a worktree suits it better.
- `SELO_COMMIT_MESSAGE`, what a commit says under its subject: `detailed` (default) the stages and the decisions; `short` one or two lines; `subject` nothing. The `Spec:` line stays at every level where the project's commits carry one, not counted. It holds for every commit an agent makes in a selo project, with a skill or without; the decisions left out are in the work's report.
- `SELO_WORKTREE=always`: `pilot` adds ` --worktree` to a prompt without it, except for `land`, in a session already in a worktree, or for a blueprint already under way in this checkout; `never` (default). A lane's own command, typed, stays where it runs.
- `SELO_REVIEW` (`useful`, the default · `always`), `SELO_CODE_REVIEW` (`useful`, the default · `no` · `open` · `always`), `SELO_TARGET` (a branch) and `SELO_REFLECTION` (`notes`, the default · `propose` · `off`): read, but no rule stops for a review, lands on another branch or proposes a reflection yet; the work's report names the ones you set that ask for it.
- `SELO_QUESTIONS` and the approvals are independent: `SELO_QUESTIONS=none` with `SELO_COMMITS=ask` still asks a fastlane's commit yes. `SELO_ROUTING=on`, `SELO_QUESTIONS=none` and `SELO_MODE=auto`: you ask in a sentence, the session ends with the work on the base branch (in a worktree, squashed and registered, landed without your yes by a session in the base checkout); you read the Business decisions in its report, after the commits.
- The old keys, read for one version when the new one is absent: `SELO_LAND=auto` is `SELO_MODE=auto`, `SELO_COMMIT=auto` is `supervised`, `SELO_PILOT=auto` is `SELO_QUESTIONS=none`.
- **Per project:** the same `env` block in `{project}/.claude/settings.local.json` (never committed) wins over your `~/.claude/settings.json`, per variable: Claude Code's order is managed > `--settings` > the project's local file > the project's shared `.claude/settings.json` > yours. A shared project's `env` waits for the workspace to be trusted. A worktree session reads the main checkout's local file, except on Windows, where it reads the worktree's own `.claude/settings.local.json`; a landing runs in the base checkout and sees the main one. A `SELO_MODE` left in a project's file still reads there, over your own `SELO_COMMITS` and `SELO_MERGE`.
- `SELO_MODELS`: the models' preset, `standard` (default: opus to plan, code and review, haiku to run and search) or `lean` (sonnet codes). `SELO_MODEL_{PLANNER|IMPLEMENTER|REVIEWER|RUNNER|EXPLORER|TESTER}`: one role's model, the others keep the preset, the tester following the implementer (`docs/manifest.md`, "Models").
- `SELO_EFFORT_{PLANNER|IMPLEMENTER|REVIEWER|RUNNER|EXPLORER|TESTER}`: the effort of one role's agents (the tester's: the implementer's when unset), `low`, `medium`, `high`, `xhigh` or `max`; absent (default): Claude Code's own rules (`docs/manifest.md`, "Efforts").

## Running the app

```
/selo-flow:run            every component, dev servers
/selo-flow:run web demo  the front's demo and the API's, seeded data
/selo-flow:run stop
```

Each worktree that runs the app gets a slot: its ports are the manifest's `port` and `demo_port` + 10 × slot, so two worktrees run side by side and the same worktree keeps its ports. `try` and the browser test of `build` and `fastlane` run on it too. Outside a session: `node selo-run.mjs [component | all] [--demo]` at the project's root, Ctrl+C stops it. A service of `selo.yaml` is one per repository and outlives the run: `--stop {service}` stops it. With `fixed_ports: true`, one checkout runs at a time: a browser test waits its turn and Selo Ops resumes its session, or you hand it over with « Tu peux prendre la main » (without Selo Ops, the session asks you). What runs, who started it, the exit codes and the logs: `node selo-run.mjs --status` (`docs/runs.md`).

## Commits

```
git add {new files} && git commit --only -m "feat(due-date): api — optional due date" -m "Spec: pending (.planning/blueprints/2026-10-21-due-date.md)" -- {files}
```

- Name the files: never `-a`, `git add -A`, `git add .` or `--amend`.
- A code commit carries `Spec: home +FR-18 ~FR-03 · todo ~BR-06`, `Spec: pending (…)` during a build, or `Spec: none ({reason})`. The commit hook warns when it is missing; it also refuses a landing session's `cd` into a worktree, naming the form that does not move it.
- On the base branch, other sessions share the checkout: `--only`, and a file another session is editing waits for its commit. In a worktree, commits go on its branch and land squashed.
- `.planning/changelog.md`: one entry per work you see (a blueprint, a fastlane's `feat` or `fix`), `- Added|Changed|Fixed — {what the user can now see or do}` under today's `## {date}` (or in the language and under the headings the project's `CLAUDE.md` says), newest first, carried by the work's last commit (`spec merged`, or the fastlane's last commit). A refactor, tests, tooling or docs: none. With `changelog: fragments` in `selo.yaml`, a worktree's work writes its entry to `.planning/changelog.d/{worktree}.md` instead, folded into `changelog.md` by its landing; `fragments-keep` leaves the fragments for your own release script.

## Remember

- Agents **never push**. You push.
- Integration tests run only when you ask, by name.
- `✅ JOB DONE` footer = the job is done: its commits, on the branch named, the `Changelog:` entry it wrote, then one `Next:` line per next step (what it does · `the prompt`); a free request answered without a commit shows the recap alone.
- No footer (a question, a commit to approve, a failure, a side question answered while a work waits on the person): a `Status:` line says where the job stands, right before the question or the commit. Selo Ops gathers these lines and the footers' recaps into the session's recap.
- Selo Ops: the `selo-feed` plugin, enabled once at user scope (`claude plugin install selo-feed@selo --scope user`), writes one JSON per session and per project under `~/.claude/selo/` (`SELO_OPS_DIR` overrides it), silently, in a selo project or not. `node {selo-feed}/scripts/ops.mjs scan {root}` rescans a project with no session open.
- The session's model is yours to pick: your `SELO_MODELS` and `SELO_MODEL_{ROLE}` say which one each role is meant for. Its subagents follow them: the model hook puts the plugin's own agents (`implementer`, `planner`, `tester`, `reviewer`, `runner`), and an `Explore` or `Plan` spawned with no model, on their role's model, and on its effort when you set one (`SELO_EFFORT_{ROLE}`); a review you ask on another model or effort (` --model {model}`, ` --effort {level}`) runs on it, your settings unchanged. The session's own effort stays the one you picked in Claude Code.

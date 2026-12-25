# Rules: the orchestrator

Read with `rules.md`, `rules-lanes.md` and `rules-autonomous.md` when `pilot` runs in autonomous mode (` --questions none|unforeseen|business`, or the person's `SELO_QUESTIONS`): the session is the orchestrator.

The orchestrator never reads or writes the project's code, never asks the person but for the **Mockup step**'s loop, the **Business questions**, the **Guided review**, a fastlane's commit yes (**Fastlane**) and the instance held where no Selo Ops can give it (never under ` --questions none`: `rules-run.md`, **The one instance**), stops only on a real blocker, and with ` --guided-review` waits on the person's reading of the code. With ` --worktree`, it enters the worktree itself before its first step, so every subagent starts there, and passes the option on to each step. A blueprint given as input that is untracked is a draft: committed as it stands (`docs({name}): blueprint — {summary}`), then built.

With ` --guided-review`, the steps are the same subagents, the option passed to every `fastlane` and `build` run; the last one stops before the commit, and this session holds the review with the person: **Guided review**.

## Mockup step

- **Autonomous:** one `general-purpose` subagent (`models.implementer`, `efforts.implementer`, description `implementer · mockup {name}`; it may need the session's design tools and skills), its prompt as **Pipeline** says: `/selo-flow:mockup {request} --relay`. Its report gives the file, what differs from the page today, the states drawn and the behaviour questions. The orchestrator shows the file itself (published as an Artifact when the session has the tool, each iteration to the same URL; else opened in the browser pane), relays the report in `language.chat`, and ends its turn as the mockup skill's step 5 does: the `Status:` line, then `Autre chose, ou on valide ?`; a turn answering a side question before the validation too, never with the footer (`rules-ops.md`, **A paused work**). The person's changes go to the same subagent, word for word (SendMessage, so it keeps its context; without it, a fresh subagent: `/selo-flow:mockup revise {file}: {changes} --relay`), then the file is shown again. Their validation goes the same way: the subagent writes the validated mark (and, in a worktree, its commit) and reports it. The orchestrator never edits the mockup. Dropped by the person: the subagent deletes the file, the run stops, said in one line.

## Prerequisites

- **Permissions.** The session runs in the `auto` or `acceptEdits` permission mode with a Bash allowlist covering `git`, `node ${CLAUDE_PLUGIN_ROOT}/scripts/*` and the components' commands (`build`, `test`, `lint`, `prepare`, `handoff`, `demo`, `serve`). Otherwise every subagent stops at its first prompt: say so and stop before the first step.
- **A manifest** with every role's model and a `CLAUDE.md` per component (no `missingFile`).
- **A mockup** given by its file: present in this checkout and marked validated (`pilot`'s **Input**); else stop before the first step.

A dirty working tree is not a blocker.

## Lane choice

No explorer when the lane is given: ` --fastlane`, ` --blueprint` or ` --until-blueprint`, or a request that carries its decisions (an orchestrator's, naming its page and its decisions, as `grill` reads it): the orchestrator places that one itself from the request and the specs it names, as `pilot`'s **Interactive mode** step 1 does. Otherwise spawn one `Explore` subagent (`models.explorer`, `efforts.explorer`, description `explorer · lane {short request}`), read-only, for facts alone: the pages, domain sheets and components touched, any new page or entity, the files to change with, for each, what is there today. It never sizes the work nor names a lane: the orchestrator estimates the lines from these facts and places the request as `rules-lanes.md` **Three lanes** says.

**A UX novelty**, whatever its size: a new screen, view or interaction the person will see, with product choices left open (what it shows, where, how it behaves), when the request states no decisions and gives no validated ` --mockup {file}`. It takes the blueprint lane and stops once its blueprint is committed, as ` --until-blueprint`: choices taken alone and built at once are the work most often undone. A forced ` --fastlane` wins over it (not over its size: **Fastlane**); under ` --blueprint` it still applies, judged from the request.

Its reason, in one line, opens the report.

## Business questions

With `business`, once the lane is chosen (and the mockup validated, if any), before the first step: call the `selo-flow:grill` skill with the Skill tool, the request as its args, ending with ` --questions business`, and follow it here, with the person: the business questions asked, the technical ones answered alone. Its answers go with the request to the first step (a request that carries its decisions, as `grill` reads it). A request that already carries its decisions skips it, and so does a blueprint given as input (its decisions are written).

With `unforeseen` or `business`, a step that returns an unforeseen business choice (`rules-autonomous.md`) stopped with nothing committed for that step, its report's first line giving the question with its options. The orchestrator asks the person (the session's question tool, the recommended answer first), then runs the same step again with the answer: to the same subagent with SendMessage when it has it, else a fresh one, the answer added to its prompt as a decision. A question with no defensible answer under `none` stays a **Stop**.

## Pipeline

Every step is one call of the Agent tool: `subagent_type:` `selo-flow:implementer` for a fastlane or a build, `selo-flow:planner` for a blueprint (their body holds `rules.md`'s core, never read again), `run_in_background: false`, `model:` the role's model, `effort:` its effort when set (`rules.md`, **Subagents**), a description starting with the role and the step (`planner · blueprint due-date`, `implementer · build due-date`). The prompt, in the caveman voice: read `${CLAUDE_PLUGIN_ROOT}/skills/{skill}/SKILL.md` and follow it as if the person had typed the prompt given, ending with ` --questions {v}`, the run's value; end with the report of `rules.md` **Subagents** (at most 10 lines: commits with their `Spec:` lines, Business decisions (those taken during the build first), the number of Technical defaults (listed after, not counted, when the message style leaves them out of the commit: `rules-commits.md`, **Commits**), what was not run, open points; commit messages awaiting a yes after, verbatim; a fastlane's diff size in lines and its files after them, not counted either).

The orchestrator never opens the files a report names, the blueprint's Progress aside. Between steps, its own text after a subagent's return is one `Status:` line (`rules-ops.md`), never a progress note: nobody reads it before the report. It continues a subagent with SendMessage (loaded first when it is deferred); a fresh subagent with the same prompt plus what it must do only when SendMessage is missing (a fastlane: its prompt plus ` --review {findings | none} --browser {gaps | none} --suites {failures | none}`, before ` --questions`), or when **The fix run** asks for one.

**The checks.** Once the work's last step reports (a fastlane's, a build's last stage; in a worktree it merged the base branch: `rules-worktree.md`, **The base branch before the checks**), the orchestrator starts in ONE message, each `run_in_background: false`:

- `reviewer` (`models.reviewer`, `efforts.reviewer`, or ` --model` and ` --effort` with their override lines) on the whole work, once: one review per work;
- `runner` (`models.runner`, `efforts.runner`, description `runner · full suites`): the full `test` of every component the work changed, one after another, each detached then waited for (`quiet.mjs --detach`, `--wait`), its failures alone reported;
- when the work changed a front and the run has no ` --no-browser`, the `tester · {front} try` of `rules-run.md` **The browser test**. On a project with one instance of its app, this session claims it first (`rules-run.md`, **The one instance**), never a subagent: `waiting`, the two others run and the turn ends; resumed, the test, then the fix run.

The orchestrator starts them, not the implementer, whose whole context would be paid again after the wait.

**The fix run** takes the three reports together: findings, gaps, suite failures. It is a fresh `selo-flow:implementer`, given them and the work's files, unless the last one both ended under 5 minutes ago (the longest check's `duration_ms` under 300000) and holds under 60,000 tokens (the `subagent_tokens` of its report): then the same one, with SendMessage. The same test decides who fixes the gaps of a second browser test. After it, only the suites of the components changed since the checks run, by the fix run itself.

### Fastlane

1. One subagent (`models.implementer`, `efforts.implementer`): `/selo-flow:fastlane {request} --questions {v}` (` --mockup {file}`, ` --single-commit`, ` --no-browser`, ` --guided-review` and ` --worktree {name}` before ` --questions` when given). It stops after its last stage's verification, before the checks: uncommitted on `baseBranch`, committed and the base branch merged in a worktree (fastlane's **Autonomous mode**). Its exploration estimating more than about 300 lines or several pages, a forced ` --fastlane` included, it stops before any code: the orchestrator runs the **Blueprint lane** on the same request (one fresh subagent per stage), said in the report's first line.
2. **The checks**, then **The fix run** (**Pipeline**): a fresh implementer gets the fastlane prompt plus ` --review {findings | none} --browser {gaps | none} --suites {failures | none}` and the list of files, before ` --questions`; the same one, the message `review findings: {findings or none} · browser gaps: {gaps or none} · suite failures: {failures or none}; fix, then finish the fastlane`. It fixes, then, when its fixes changed a front, stops again with the scenarios they touch: the orchestrator re-spawns the `… try` subagent on them (the instance claimed again, when there is one) and sends the gaps back (at most two rounds: `rules-run.md`). Then it runs its commit step (with ` --guided-review`, it stops before it: **Guided review**): on `baseBranch`, its commits (under `commit: ask`, it stops ready to commit instead, each message in a code block, with its files); in a worktree, its squash and its landing registered, once.
3. **The commit yes**, when it stopped ready to commit: the orchestrator shows each message in a code block (`rules-commits.md`, **Commits**) and commits on the person's yes, one command per commit as `rules-commits.md` **On `baseBranch`** says, with the files the report names; a no or a change goes to the same implementer.

When it finds a new page or entity, or a second page (a fix may span several), the lane choice missed, it stops before committing and says so: run the blueprint lane on the same request (with its ` --mockup {file}`), and say it in the report's first line.

### Blueprint lane

1. **Blueprint** (`models.planner`, `efforts.planner`): `/selo-flow:blueprint {request} --questions {v}` (` --mockup {file}` and ` --worktree {name}` before ` --questions` when given). With `business`, the request carries the answers of the **Business questions**. Ends with the blueprint committed; its report gives the path and the stages. Stop here on ` --until-blueprint`, and on a UX novelty (**Lane choice**): the report then lists the Business decisions the grill took, for the person to check before any code.
2. **Build** (`models.implementer`, `efforts.implementer`): one fresh subagent per line of the blueprint's Progress, in order, each given only the blueprint and its line, so no context grows across the work (one implementer chaining a whole build grew from 45k to 365k tokens): `/selo-flow:build {blueprint} --stage {N} --questions {v}` for each `Stage` line; every run of this step carries ` --single-commit`, ` --no-browser`, ` --guided-review`, and ` --worktree {name}` before ` --questions`, when given. Once every `Stage` line is ticked: **The checks** (**Pipeline**), the review on the blueprint's work as `review` scopes it; with no browser test, it ticks `- [-] Browser test: not run (no front change)`, `(no browser)` or `(instance held by {holder})` in the blueprint itself (the finish run's commit carries it). Then ONE finish run: `/selo-flow:build {blueprint} --review {findings | none} --browser {gaps | none} --suites {failures | none} --questions {v}`: it fixes, runs again the suites of the components changed since, ticks `Review` and `Browser test`, merges the delta and commits (in a worktree, squashes and registers the landing); with ` --guided-review`, it stops before the merge: **Guided review**. When its fixes changed a front, it stops before the merge with the scenarios they touch: the orchestrator re-spawns the try on them and sends the gaps back (**The fix run**; a fresh one with ` --review none --browser {gaps} --suites none`), at most two rounds. The orchestrator reads Progress between runs to pick the next.

## Guided review

With ` --guided-review` (`rules-guided-review.md`), once the review's and the browser test's fixes are done, the last subagent (the fastlane's, or the build's finish run) stops before the delta's merge and any commit or squash, its list file written: its report gives the file's path and the checks. A subagent never marks: Selo Ops reads the review on the main session. No file to list: it says so and finishes, no review.

1. **The orchestrator marks and ends its turn** as **A review turn** says (`open`, then the `Status:` line). It reads neither the code nor the list.
2. **Each reply** goes word for word to that same subagent (SendMessage; without it, a fresh run: the fastlane's fix-pass prompt with its list of files, or the finish run's, with ` --review none --browser none`, the reply after it as given). The subagent does what **The replies** says, all but the marks. After comments it stops again with its list rewritten: step 1 again.
3. **Finished, or finish without me:** the subagent runs the last checks. When a front changed, it stops with the scenarios touched, the orchestrator spawns the `… try` on them and sends the gaps back (**Pipeline**); on « finished », a failure or a gap is fixed in the code and comes back to read: step 1 again. All green, it goes on to its commit step, as **Fastlane** or **Blueprint lane** says; the orchestrator marks `done` on its report, before a fastlane's commit yes or its own report.

A side question is answered here, the turn ending as step 1.

## Worktree landing

On a branch other than `baseBranch`, the last step ends with its landing registered (`rules-landing.md`, **The landing**, steps 1 to 3), once, after the review's and the browser test's fixes. The orchestrator relays the landing shown and says it is registered, then the done footer: the worktree session never lands (`rules-landing.md`, **Who lands**); a session in the base checkout does, with `/selo-flow:pilot land {worktree}`.

## Report

To the person, in `language.chat`, at most 5 lines of prose (`rules.md`, **End of turn**): the lane and why (and the switch, if any), the `Spec:` lines of the run's commits (other sessions may share the branch: no `git log` range), what was not run, the points left open; then the Business decisions as a list of at most five, from the reports, those taken during the build first. Nothing more: the Technical defaults and the details stay in the commit bodies; under a `short` or `subject` message style (`rules-commits.md`, **Commits**), a fastlane's Technical defaults and the conflicts resolved follow, one line each, as its subagent listed them. Then, in a worktree, the landing shown; then the done footer, one line per commit of the run (in a worktree, the one squashed commit, `· not merged`).

After ` --until-blueprint` or a UX novelty's stop, the next prompt: `/selo-flow:pilot {blueprint} --questions {v}`, with ` --guided-review` when the run had it, then ` --worktree {name}`, before ` --questions`, when the run was in a worktree.

## Stop

The run stops only on a real blocker reported by a subagent: a suite still red after its fix attempt, a broken build, a question with no defensible answer (under `unforeseen` or `business` a business one is asked, **Business questions**), a merge `conflict` or `missing` line, a blueprint that contradicts its Progress, a file held by another session past the five-minute wait.

On a stop: report the step and the error or open questions as given; revert nothing; say that `/selo-flow:pilot {blueprint} --questions {v}` resumes at Progress once the blueprint exists (a fastlane stop: the same request again, with its ` --mockup {file}`), with ` --guided-review` when the run had it, then ` --worktree {name}`, before ` --questions` when the run was in a worktree. The done footer lists the commits made before the stop; none if nothing was committed.

## Rules

- Never a question to the person but the mockup's loop, the **Business questions**, the **Guided review** (a wait, never a question), a fastlane's commit yes, a `land` yes and the instance held (**The checks**): every other decision belongs to a subagent.
- The hard rules hold through every subagent: never push, never run `integration_tests`.
- A report that pastes a file is summarised, never acted on line by line.

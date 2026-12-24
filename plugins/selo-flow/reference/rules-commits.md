# Rules: commits

Read with `rules.md` before a commit, or to find the commits of a work.

## Where commits go

The current branch decides (`git branch --show-current` against `baseBranch`): on `baseBranch`, below; on another branch, the worktree variant (`rules-worktree.md`). With ` --single-commit`, also `rules-single-commit.md`.

Both variants: files named on `git add` (never `-A`, `git add .`, `-a`): it keeps build output and secrets out. Never `--amend`, never push. The `Spec:` line on every code commit. A commit is made with `-m` twice (subject, then body), the simplest form across shells. A detached project commits in two repositories: `rules-detached.md`, **Git**.

### On `baseBranch`: one shared checkout

Work is committed on `baseBranch` as it goes: no feature branch, no squash. Several sessions share the checkout:

- **a fastlane's commits wait for one yes**: their messages shown in code blocks, all made on the person's yes, unless the person's `commit` is `auto` (`node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs`: `rules.md`, **Settings**), whatever the questions: under an autonomous `pilot` with `commit: ask`, the subagent stops ready to commit and `pilot` relays the yes; a build's stage commits need none (the blueprint's yes covers them), nor does the blueprint's own commit in autonomous mode;
- commit in one command, naming the files this work wrote: `git add {new files} && git commit --only -m "{subject}" -m "{body}" -- {files}`; `--only` leaves out what other sessions staged;
- a file you must change that holds another session's uncommitted edits: do not write it; wait up to five minutes for that session's commit, else stop and name the file;
- a dirty tree is not a blocker;
- **a work's commits** are those whose subject has its scope (`({name})`), from the one that added the blueprint (`git log --diff-filter=A --format=%H -- {blueprint}`), or the fastlane's own hashes, to `HEAD`: other sessions' commits sit between them, so a review never takes the whole range;
- a suite that fails outside this work's files: list the files other sessions changed (`git status` minus this work's list), say `foreign uncommitted changes in {files}`, do not investigate, commit; the full suites at the end of the work re-run it.

## Commits

`{type}({scope}): {summary}`, type in `feat`, `fix`, `refactor`, `perf`, `test`, `docs`, `tools`, `ops`, `chore`. The scope: a blueprint's commits use the blueprint's name (`feat(due-date): api — optional due date on a todo`); a fastlane commit uses the page it touches (`fix(home): …`), else the domain sheet (`fix(todo): …`), `app` for the shell, `tooling` for the tooling. A stage commit is `{type}({name}): {stage} — {summary}`. The project's `docs/CONTRIBUTING.md` wins.

A commit that needs the person's yes shows its exact message (subject and body) in a code block, as the last text of the turn, in the same message as the question or the call that shows it (a next-step box with a yes button is fine); never a bare "Commit?". The yes approves the commit and its message. A commit made without a question (a stage) uses the subject announced beforehand: the blueprint's Stages line, or the one stated before coding; when the work drifted, the report says the subject used and why.

**The message style**, the person's `SELO_COMMIT_MESSAGE`, for all their projects or for one (`node ${CLAUDE_PLUGIN_ROOT}/scripts/settings.mjs`: `commitMessage`, read before a work's first commit, never guessed), says what comes under the subject, in every commit of every lane, whatever body a rule or a skill describes:

- `detailed` (default): the body as each rule and skill describes it;
- `short`: one or two lines, what changed and why;
- `subject`: nothing.

It only shortens: it never adds a body the project's commits do not use, and a body the team's own convention requires (`docs/CONTRIBUTING.md`, « Team commits », a commit check) stays, as short as that convention allows.

The `Spec:` line stays at every style wherever this project's commits carry one (**The `Spec:` line**; a detached project's own commits have none, except under `planning: project`), as do a companion commit's `Code:` line and the trailers: each on its own line, none counted. What a shorter style leaves out is not lost: the Business decisions, a fastlane's Technical defaults (a blueprint holds its own) and the conflicts resolved, with their choices, are listed one line each in the work's report, after its counted lines, a subagent's for its orchestrator to relay; the landing shown by the worktree session gives the Business decisions, as at every style. The person's yes covers the message as shown, already in its style.

## The `Spec:` line

**The `Spec:` line.** Every commit that touches code carries one in its body, one group per file, ` · ` between them:

- `Spec: home +FR-18 ~FR-03 · todo ~BR-06` — the ids this commit adds, changes, removes;
- `Spec: pending (.planning/blueprints/{file})` — a stage of a blueprint not merged yet: its ids are not final;
- `Spec: none ({reason})` — no behaviour changed.

Before a commit that changes a spec, run `spec-check {slug} --cite "{ids of its group}"` for each file. The plugin's commit hook warns, never blocks: a code commit with no `Spec:` line (a commit touching only `plugin.json`, `package.json`, `package-lock.json` or a `CHANGELOG` is exempt), ids that do not check, a `pending` blueprint that does not exist or is already merged.

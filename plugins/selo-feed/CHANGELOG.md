# Changelog

Why each change to the ops export exists. Newest first. The export's history before this plugin is in `plugins/selo-flow/CHANGELOG.md` (2.0.0 to 2.0.3).

## 2026-12-24 — selo-feed 3.15.3: a fluid process (Selo Ops #314)

- The tests set `TEMP` and `TMP` to the long form of the temp folder first (`tests/long-temp.mjs`): « a plain root is exported without the workflow » failed on a machine whose temp folder has an 8.3 short form.
- `commit-hook.mjs`: selo-flow's copy, which also refuses a landing session's move into a worktree.
- `manifest.mjs`: selo-flow's copy, with the `tester` role (`SELO_MODEL_TESTER`, `SELO_EFFORT_TESTER`, the implementer's when unset).
- The squash of selo-flow's `landing.mjs finish` counts as the session's commit: the script commits by itself, with no `git commit` in the command.
- `spec-check.mjs`: selo-flow's copy, with `--read` (a zone or rules of a sheet alone).
- At a session's end, the project file of a root whose folder has been gone for a week is deleted (`gone.json` keeps since when each was seen gone; a drive not there, a network path or a read that fails is never « gone »), and so is the session's folder under `locks/`: both stayed for ever.

Version 3.15.3.

## 2026-12-22 — selo-feed 3.15.2: a session records the selo-flow version it loaded, not its installation's (Selo Ops #312)

A session was recorded with the version of `installed_plugins.json`, its project's installation first, while Claude Code reads a plugin of a folder marketplace in that folder (`claude plugin list --json`: `readFromFolder`, `folderVersion`). A project installation left behind marked every new session « En retard ».

- **`plugins` of the session file** (`pluginsOf` in `ops.mjs`): when the « selo » marketplace is a folder of the machine, the version in that folder's `plugin.json`; else, or when it cannot be read, the installed one as before.
- **The pane's header** (`register.tsx`) names the versions the session file gives, the installed ones until it has them.

Version 3.15.2.

## 2026-12-22 — selo-feed 3.15.1: selo-flow's manifest parser, a companion tested in the main checkout (Selo Ops #306)

`scripts/manifest.mjs` follows selo-flow's: a home in the vault is read in the main checkout's `.selo/` while a branch is tested there. The export's shape is unchanged.

Version 3.15.1.

## 2026-12-22 — selo-feed 3.15.0: selo-flow's manifest parser, with an effort per role (Selo Ops #300)

`scripts/manifest.mjs` follows selo-flow's: the resolved manifest adds `efforts` (`SELO_EFFORT_{ROLE}`), an unknown level a warning. The export is unchanged.

Version 3.15.0.

## 2026-12-22 — selo-feed 3.15.0: the guided review in the export, step marks dropped (Selo Ops #298)

selo-flow's ` --guided-review` (`reference/rules-guided-review.md`), which replaces ` --step-by-step`, ends its turns on `ops.mjs guided-review {open|done} "{list file}"`, the work's files listed as JSON outside the repository. Selo Ops needs the list and whether the review is open to show the files to read.

- **`run.guidedReview`**, `{ step, file, list, at }`: set at each mark on the run that marks, `step` `open` or `done`, `file` the list file's path as the mark gives it (forward slashes), `list` its JSON as written. A missing file, one past 256 KB, one that is no JSON object with a `files` array, or a mark with no path keeps the last; a run that never marked a guided review has no such field. A plain root ignores the mark.
- **`ops.mjs step …` marks are ignored** and `run.stepByStep` is no longer written; a session file written before keeps its own. Additive for its readers, no schema bump.
- **The hook** no longer leaves early on a Bash call that is a guided review's mark; `ops.mjs guided-review …` itself does nothing.

Version 3.15.0.

## 2026-12-22 — selo-feed 3.15.0: the version bump belongs to selo-ops' landing script

The component's `land` command is gone from `CLAUDE.md`: it never ran, the plugins not being components of `selo.yaml`.
`scripts/land.mjs after` folds the fragments and bumps the version instead.

## 2026-12-21 — selo-feed 3.14.0: the export reads a selo home in the vault, and a detached project's own .planning

selo-flow 3.24.0 puts a detached project's selo home in the person's vault (`project` BR-37) and, under `planning: project`, leaves its `.planning/` in its own repository (`project` BR-41). The export read the home under `.selo/` only, and `.planning/` always in the home. Plain and attached roots, and a home in `.selo/`, are unchanged.

- **A home in the vault** (`ops.mjs`): from the base checkout, its files' paths are absolute (`{vault}/Artefacts/{folder}/.planning/…`), since they lie outside it, and git about them runs in the vault; a next prompt still names `.planning/blueprints/…`. A commit in the vault is marked `companion: true`. A worktree's home, `.selo/Artefacts/{folder}/`, is given from the checkout.
- **`planning: project`** (`ops.mjs`): the blueprints, sheets and mockups, and their git state, are read at the root, as an attached project's; an edit there names the run's blueprint and sheets.
- `scripts/manifest.mjs`, `spec-check.mjs` and `commit-hook.mjs`, byte-identical copies of selo-flow's, follow both. Tests: `tests/detached.test.mjs`.

Version 3.14.0.

## 2026-12-21 — selo-feed 3.14.0: a session's selo plugin versions and a project's selo version in the export

Selo Ops compares the selo plugins' versions of each session and each project with the version being developed in selo-ops (blueprint `2026-12-21-plugin-versions.md`, `project` BR-38 to BR-40, `session` BR-101). The session file only gave `writtenBy`, the selo-feed that last wrote it, never the versions the session loaded; the project file never gave the manifest's `selo` field.

- **The session file**: `plugins`, `{ "{name}": "{version}" }`, written at a `SessionStart` of source `startup` or `resume` (a resumed session loads the plugins installed now), kept by a compaction or a clear: each `{name}@selo` of Claude Code's `installed_plugins.json`, the install of the session's checkout (or of its main checkout) before the user's, another project's never; selo-feed's own version as loaded. A session started before 3.14.0 has none. `pluginsOf(root)` in `ops.mjs`.
- **The project file**: `manifest.selo`, the manifest's `selo:` version, `null` when absent. Additive, no schema bump.

Version 3.14.0.

## 2026-12-21 — selo-feed 3.13.0: the export reads a detached project's folder of a shared companion

selo-flow 3.23.0 shares one companion between a person's detached projects, each in its folder `.selo/{folder}/` on its own branch (`project` BR-28, BR-29), and converts an attached project into a detached one (BR-23). The export read the home at `.selo/` only. A companion of its own, made before, reads as before.

- **The project and session files** (`ops.mjs`): a detached root's home is `.selo/` or its folder `.selo/{folder}/`; its selo files are read there and given from the checkout (`.selo/{folder}/.planning/…`), a page sheet's path matched under the folder; git about them, and a companion commit (`companion: true`), runs in the clone `.selo/`. A clone with two projects' folders checked out reads as no home instead of failing.
- `scripts/manifest.mjs`, `spec-check.mjs` and `commit-hook.mjs`, byte-identical copies of selo-flow's, follow its shared companion (`folder`, `companion`, `companionBranch`, a companion commit kept to its project's folder) and the conversion (a detached project's commit may delete a root selo path, never add one). Tests: `tests/detached.test.mjs`.

Version 3.13.0.

## 2026-12-21 — selo-feed 3.12.0: the export reads a detached project's selo home

A detached project keeps selo's files in `.selo/`, a repository of its own nested in the checkout and left out by `.git/info/exclude` (selo-flow's `rules.md` « A detached project », blueprint `2026-12-19-detached-project.md`). The export saw no `selo.yaml` at its root and wrote it as a plain root. Plain and attached roots are unchanged.

- **The project file**: a detached root is a selo root (from its checkout, a sub-folder or inside `.selo/`), with a new `detached` field (`false` elsewhere). Its blueprints, sheets and mockups are read under `.selo/.planning/` and given from the checkout (`.selo/.planning/…`, so a next prompt opens from the root); a blueprint's draft state, a sheet's last commit, a stage's sha and a mockup's committed state come from the companion's git; `changedCount` counts both repositories' uncommitted files. A selo worktree reads its own `.selo/` worktree.
- **The session file**: an edit under `.selo/.planning/` names the run's blueprint and sheets; the dirty files include the companion's; a commit in the companion (`git -C .selo commit`, or from inside `.selo/`) is found in the companion's log, marked `companion: true`, its `Spec:` line read, a stage commit moving its build's step; a command committing in both repositories gives both commits, the project's first. A prompt naming `.planning/blueprints/…` finds the blueprint in the home.
- `scripts/manifest.mjs`, `spec-check.mjs` and `commit-hook.mjs`, byte-identical copies of selo-flow's, follow its selo home (`seloHome`, `findHome`, the manifest's `home` and `detached`, the commit hook's refusal of a selo path or a `Spec:`/`Code:` line in a project commit, `missingCompanion`, the warning on a companion without the base branch). Tests: `tests/detached.test.mjs`.

Version 3.12.0.

## 2026-12-21 — selo-feed 3.12.0: step marks and the dev plan in the export (Selo Ops #273)

selo-flow's ` --step-by-step` (`reference/rules-step-by-step.md`) ends each step turn on `ops.mjs step {plan|file|change|done} {plan file}`, the plan written as JSON outside the repository. Selo Ops needs the plan and the step to show the plan, the file waiting and its state.

- **`run.stepByStep`**, `{ step, file, plan, at }`: set on the run of the command at each step mark, `plan` the plan file's JSON as written. A missing file, one past 256 KB, one that is no JSON object with a `files` array, or a mark with no path keeps the last; a run that never marked a step has no such field. A plain root ignores the mark, as it ignores `mark`.
- **The hook** no longer leaves early on a Bash call that is a step mark; `ops.mjs step …` itself does nothing.

Version 3.12.0.

## 2026-12-16 — selo-feed 3.11.1: the manifest copy no longer refuses a skinned project

`scripts/manifest.mjs`, the byte-identical copy of selo-flow's, checked a component's `skin` against its own `skins/` folder, which this plugin does not ship: every project naming a skin got `error: Manifest: component "web" names unknown skin "…"` on its project file. The check now runs only where the skins are (selo-flow). Test: `tests/shared.test.mjs`.

Version 3.11.1.

## 2026-12-10 — selo-feed 3.11.0: one reading of the footer, `scripts/footer.mjs` (W12)

The selo review of 2026-12-10 found the done footer read by two sets of regexes that disagreed: the export rejected a whole footer for a `Next:` line without its prompt (the session stayed « turn-ended », never archived) and a commit subject without a scope (`chore: …`), read an « Open questions » heading quoted in a report's last lines as a question, and read `Status:` inside code blocks; Selo Ops' web accepted all of these.

- **`scripts/footer.mjs`**, dependency-free, holds the shapes once: the done footer (heading outside a code block, only footer lines after it, `Next:` with its prompt optional), the commit proposed in the closing code block (a known type, the scope optional), the last `Status:` line outside code blocks. `ops.mjs` reads the end of a turn through it; Selo Ops' web mirrors it (`markdownShapes.ts`) and runs the same cases, `tests/fixtures/footer-cases.mjs` (data only).
- **A valid footer is never a question**: open questions above it no longer hold the job open (the `classifyEnd` tests flipped on purpose).
- `scripts/manifest.mjs`, the byte-identical copy of selo-flow's, knows the components' new `land` command.

Version 3.11.0.

## 2026-12-10 — selo-feed 3.10.2: the manifest and spec-check copies follow selo-flow 3.18.0

`scripts/manifest.mjs` and `scripts/spec-check.mjs`, byte-identical copies of selo-flow's: the manifest reads the new `changelog` key (`file`, `fragments`, `fragments-keep`), and spec-check gains `--renumber` and no longer calls a second definition with the same rule text a duplicate id, reporting it as `repeated` (the selo review of 2026-12-10, W1, W2). The export itself reads neither.

## 2026-12-10 — selo-feed 3.10.1: the commit hook's copy follows selo-flow 3.17.0

`scripts/commit-hook.mjs`, a byte-identical copy of selo-flow's: it finds the project from the command's `git -C {dir}` or `cd {dir}`, so a commit in another repository gets no `Spec:` warning (the selo review of 2026-12-10, W16).

## 2026-12-08 — selo-feed 3.10.0: `--questions none` written, never `--autonomous`

selo-flow 3.16.0 no longer reads ` --autonomous` (selo-ops #224, S-E; Selo Ops writes only `--questions` since selo-ops 84cd99e2).

- **Written**: a blueprint's `next.pilot` is `/selo-flow:pilot {file} --questions none`; the band's toggle (its state key still `autonomous`) adds ` --questions none` to an action or a next step, labelled so, and the other options go before a trailing ` --questions {v}`.
- **Still read**: `parsePrompt` reads ` --autonomous` and ` — {name}` in past prompts, so the history keeps its modes.
- **Merge order**: merge only once selo-ops' branch `worktree-dev-agent-review-fixes` is on selo-ops' main and Selo Ops runs that build.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.10.0.

## 2026-12-08 — selo-feed 3.9.0: one node spawn fewer per tool call, marks derived

The review of selo-ops' runs (#224) measured a node spawn of 75–90 ms on every tool call of every session of the machine, for the `PreToolUse` `*` hook that serves `commandPending` alone, and up to 8 `ops.mjs mark` Bash calls per work only for the feed to read.

- **`PreToolUse`** matches `Skill|Agent|Task`; the typed-command retag also runs on a plain Bash or PowerShell `PostToolUse`. A typed `/fastlane …` shows `free` until its first Bash, Edit/Write, Agent/Skill call or Stop; no exported state is lost.
- **`remote.mjs`** no longer imports `ops.mjs`: `opsDir` and `writeJson` live in it, re-exported by `ops.mjs`.
- **Marks derived** on a fastlane or build run: `commit` (a git commit), `merge` (`spec-check … --merge`), `review` (an Agent call to the reviewer), `try` (a Skill call to `selo-flow:try`, or an Agent described `… try`). The `mark` command still works for every substep.
- Shared copies: `spec-check.mjs` (cross-worktree `next`) and `commit-hook.mjs` (lazy imports, release files not code) from selo-flow 3.15.0.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.9.0.

## 2026-12-08 — selo-feed 3.8.0: Selo Ops waits a day for an answer

A person answering from Selo Ops' phone mode lost the questions after 9 min 30 (selo-ops #225, session 03a9fc8a: the second `AskUserQuestion` at 08:37:11Z, its pending file gone at 08:46:41Z, exactly +570 s; the answers then went to Claude Code's dialog). The wait was held under the waiting hooks' 600 s `timeout`, the default of a command hook, taken for a ceiling. Claude Code documents none (`timeout` in seconds, default 600), and on 2.1.339 a `PreToolUse` command hook of `timeout` 86400 sleeping 660 s had its deny honoured, not killed at 600 s.

- **`hooks/hooks.json`**: the two waiting hooks (`PreToolUse` on `AskUserQuestion`, `PermissionRequest`) get `timeout` 86400, a day.
- **`remote.mjs`**: `WAIT_MS` 86 370 000 and `HARD_EXIT_MS` 86 390 000, still 30 s and 10 s before the kill; `waitSeconds` from 30 to 86370, else 86370. The wait polls with `sleep`; the one long timer, the exit, stays far under `setTimeout`'s 2^31-1 ms. A test checks the hooks' timeout stays above both.
- **Selo Ops must follow**: it writes `waitSeconds: 570` in `remote.json` and rewrites any other value at start (its `WAIT_SECONDS`, `settings` BR-06), so the wait stays 570 s until it writes 86370. Its countdown reads the pending file's `waitUntil` and needs no change.
- A hook killed during a wait (not by its timeout) leaves its pending file `waiting` until its `waitUntil` or its session's end: up to a day now, where it was 570 s.
- `docs/revamp-2.0.0/ops-export.md` §9 (decision 39) and the README say it.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.8.0.

## 2026-12-05 — selo-feed 3.7.4: an orchestrator's grill ends when its next step starts

A pilot run with questions (`--questions none|unforeseen|business`) that called `grill` itself kept `skill: grill` and its trail through the blueprint, the build, the review, the browser test and the commit (session 45d83be5: grill from 09:10 to 12:31). Its steps' subagents read their `SKILL.md` and are given the typed `/selo-flow:{skill} …` prompt, with no Skill tool call: the orchestrator never took their skill, and nothing ended its own tool skill (`laneBack` leaves an orchestrator's main run alone). The `Agent` call's whole prompt is now read for its first selo command, queued as `cmd` in `pendingAgents`; at `SubagentStart` the subagent's run takes that skill, step and blueprint as the Skill tool sets them, and an orchestrator's main run takes them too. A helper subagent (an explorer, a runner, the reviewer) names no selo command and changes nothing. A pilot without a grill now shows `blueprint` and `build` where it showed `pilot`, as the export already said it would. `docs/revamp-2.0.0/ops-export.md` gives `cmd`.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.7.4.

## 2026-12-05 — selo-feed 3.7.3: the shared commit-hook.mjs of selo-flow 3.13.1

Copy of selo's script: the commit hook reads the message file of `-F` / `--file`. The export itself is unchanged.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.7.3.

## 2026-12-04 — selo-feed 3.7.2: a bullet opening on « À trancher » is no open question

Session c0f32cf1 (selo-ops) ended its report on a bullet « - **À trancher plus tard** : les autres liens externes… », then the done footer. `phaseOf` (3.5.2) took any line opening on « À trancher », « to decide » or « open questions » for an open-questions heading, and fell back on the body's last line as the question: the session was flagged `awaiting-answer` with the landing line as its question, so Selo Ops blocked its closing and the bug monitor never got it.

- **`openQuestion`**: a heading starts with `#` or ends with `:`; its question is the first later line ending with `?`, else a list item right under it, else none. No fallback on the last line.
- **With the footer**: `job-done` unless the body's last line ends with `?` or a heading has an open question (BR-40 kept). **Without it**: the `wrap_up` ask, a last line ending with `?`, or a heading's open question among the last 15 lines → `awaiting-answer`.
- `docs/revamp-2.0.0/ops-export.md` §5.3 steps 1 and 3 say it.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.7.2.

## 2026-12-03 — selo-feed 3.7.1: the shared manifest.mjs and slots.mjs of selo-flow 3.13.0

Copies of selo's scripts, so a project that declares `services` or `fixed_ports` still parses here: the older parser refuses a `needs` that names a service, and the project's export would carry that error. The export itself is unchanged: it uses `normRoot` and `withLock` only, never a slot file.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.7.1.

## 2026-11-18 — selo-feed 3.7.0: mode `unforeseen` exported

selo-flow 3.10.0 adds the questions level `unforeseen` (no grill at the start, a step stops only on an unforeseen business choice). `parsePrompt` exports `mode: "unforeseen"` on `--questions unforeseen`, or a `pilot` prompt without the option under `SELO_QUESTIONS=unforeseen`; a `pilot` run in that mode is an orchestrator and takes its subagents' skills, as an autonomous or business one does. `docs/revamp-2.0.0/ops-export.md` adds the value to `Run.mode`.

## 2026-11-18 — selo-feed 3.6.0: a run's mode read from --questions and SELO_QUESTIONS, `business` exported

selo-flow 3.8.0 splits the person's settings into `SELO_MODE` (approvals) and `SELO_QUESTIONS` (questions), with the run option `--questions none|business|all`; `--autonomous` stays as `--questions none`. Blueprint `.planning/blueprints/2026-11-18-mode-questions.md`.

- **`parsePrompt`**: `mode: "autonomous"` on `--questions none`, `--autonomous`, or a `pilot` prompt with neither under `SELO_QUESTIONS=none` (`SELO_PILOT=auto` while `SELO_QUESTIONS` is absent, for one version); `mode: "business"` on `--questions business`, or such a `pilot` under `SELO_QUESTIONS=business`; `--questions all`: null. The option wins over the setting.
- **Orchestrator**: a `pilot` run in `business` mode takes its subagents' skills, as an autonomous one does.
- **The band's toggles:** `--autonomous` skips a prompt that already carries `--questions`; `--no-browser` and `--worktree` go before a trailing `--questions {v}` or `--autonomous`, the order the skills read (they were appended after it).
- `ops-export.md` adds `'business'` to the `mode` union. The schema version: unchanged.
- A test of an interactive pilot passed the hook's environment through, so a machine with `SELO_PILOT=auto` saw it fail; it gives an empty one now.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.6.0.

## 2026-11-18 — selo-feed 3.5.2: open questions before the done footer are an awaiting answer

Session 37ce1b74 (selo-ops) ended an analysis on a « À trancher » list, then the done footer. `phaseOf` read the footer alone and flagged `job-done`, so Selo Ops archived the child (BR-40) before the person answered.

- **Awaiting answer**: with a footer, the body before it is read too: a heading `À trancher`, `To decide` or `Open questions` in its last 15 non-empty lines, or a last line ending with `?`, gives `awaiting-answer` (question: the first `?` line after the heading, else the last line), no recap.
- **Unchanged**: footers after a plain report, the schema version.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.5.2.

## 2026-11-18 — selo-feed 3.5.1: a commit whose message comes from a file, its output cut, is recorded

Session a47d1d2c (selo-ops, 2026-11-18) landed a branch as 8ce5793 with `git commit --only -F $T/msg.txt -- $F 2>&1 | tail -3`, and its export recorded no commit. `commitsOf` returned [] before reading git log: no `[branch sha]` line (cut by `tail -3`) and no `-m` subject. The 3.0.2 entry meant `HEAD` as the fallback for `-F` and a heredoc; that guard defeated it for any loud command. A heredoc inside `-m "$(cat <<'EOF' …)"` gave a wrong subject (`$(cat <<'EOF' feat…`) that never matched either.

- **Subjects read further**: a heredoc inside `-m`, `-F -` fed by a heredoc, and the file of `-F` (`--file`) when its path is literal and readable from the root. A recent commit with that subject is the command's, as with `-m`.
- **`HEAD` fallback**, for a command whose subjects stay unreadable (`-F $T/msg.txt`): only when its output may be cut (quiet, a pipe, a redirect, no response), never on an output saying nothing was committed, and only for a commit of the last 10 minutes. A loud, uncut command with no `[branch sha]` line still records none.
- **Segments**: a commit's arguments no longer end at the `&` of `2>&1`.
- **Limit**: another session's commit on a shared checkout, in those 10 minutes, can be taken by the `HEAD` fallback.
- **Unchanged**: the schema version, `[branch sha]` lines, `-m` subjects.
- Contract: `docs/revamp-2.0.0/ops-export.md` decision 15.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.5.1.

## 2026-11-18 — selo-feed 3.5.0: a resumed subagent is counted once

The usage review of 2026-11-17 (selo-ops, `.planning/reference/usage-review-2026-11-17.md`) recomputed a week's tokens from the transcripts: the export said 10.2M output and 2,291M cache read, the transcripts 7.6M and 1,639M (+34 % / +40 %). In one session, 19 subagent runs stood for 12 agents. A subagent continued by `SendMessage` starts again under its `agentId`: `SubagentStart` opened a new run for it, `SubagentStop` set the whole transcript on that newest run, and the older run kept its earlier full read. `/v1/stats` in Selo Ops inherited the error.

- **`SubagentStart`** of a known `agent_id`: no new run. The agent's run goes on (`working`, moved first so `MAX_RUNS` keeps it) and takes no queued Agent call, which belongs to another subagent. Its next `SubagentStop` replaces its `usage` with the whole transcript, as before.
- **Unchanged:** the schema version, a first `SubagentStart`, the session's totals (moved by the difference, as before).
- Contract: `docs/revamp-2.0.0/ops-export.md` §3, decision 38.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.5.0.

## 2026-11-17 — selo-feed 3.4.0: a `pilot` run under `SELO_PILOT=auto` is an orchestrator

selo-flow 3.2.0 lets the person's `SELO_PILOT=auto` stand for ` --autonomous` on every `pilot` run. The export read the mode from the prompt's suffix alone, so such a run was not seen as an orchestrator and did not take its subagents' skill and step.

- **`parsePrompt`**: `mode: "autonomous"` for a `pilot` prompt when the hook's environment has `SELO_PILOT=auto` (the same `env` block the skill reads). Other skills, and the schema version: unchanged.
- Contract: `docs/revamp-2.0.0/ops-export.md`, `mode`.

## 2026-11-17 — selo-feed 3.3.0: the next-step box's question and buttons reach Selo Ops

The person (2026-11-17): Claude Code's desktop app asked « Je commite les deux blueprints et la maquette ? » with its buttons, while Selo Ops showed only « Commit proposé » and the message. The hook kept the `wrap_up` box's `ask`, but a commit block as the turn's last text came first in §5.3 and set `question: null`; the buttons were never kept.

- **`classifyEnd`**: a turn that ends on a commit block stays `awaiting-commit`, and its run keeps the box's `ask` as `question`.
- **`actions`**, new on a run: the box's buttons (at most 2), `{ label, message, action }`, kept with its ask, while `awaiting-commit` or `awaiting-answer`; [] otherwise. Read at `PostToolUse` on `mcp__ccd_turn__wrap_up` into the session file's `wrapActions`, cleared by the next prompt and at `Stop`, like `ask`.
- **Unchanged:** a terminal session (no box), a question on the last line of text, the schema version (a reader that ignores `actions` reads the file as before).
- Contract: `docs/revamp-2.0.0/ops-export.md` §5.1, §5.3, decision 37.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.3.0.

## 2026-11-17 — selo-feed 3.2.0: the wait lasts what Selo Ops' setting says

Selo Ops' « Réglages » now let the person pick the delay before a question or a permission goes back to Claude Code (its blueprint `answers-settings`), saved as `waitSeconds` in `remote.json`. The hook still waited a fixed 570 s, so the setting had no effect.

- **`scripts/remote.mjs`** reads `waitSeconds` when a wait starts: an integer from 30 to 570 sets the deadline (`waitUntil`); absent, not an integer or out of range: 570 s, as before.
- **Unchanged:** the hooks' 600 s timeout and the process's exit at 590 s.
- Contract: `docs/revamp-2.0.0/ops-export.md` §9.1, decision 36.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.2.0.

## 2026-11-16 — selo-feed 3.1.0: questions and permissions answered from Selo Ops

Selo Ops becomes the remote of Claude Code from the phone (its roadmap's work 3). Step 0 checked live that a `PreToolUse` hook on `AskUserQuestion` can give the answer back (`updatedInput`) and that a `PermissionRequest` hook can allow or deny. This is the plugin's side; Selo Ops shows and answers from the contract, `docs/revamp-2.0.0/ops-export.md` §9.

- **`scripts/remote.mjs`**, a new hook on `PreToolUse` `AskUserQuestion` and on `PermissionRequest` (timeout 600 s, spinner « En attente de Selo Ops… »): writes the wait to `~/.claude/selo/pending/{stamp}.json`, its questions (text, header, options with descriptions, multi-select) or its permission (the tool and a readable line of its input: a command with what looks like a secret masked, a path, never a content).
- **Waits only in phone mode** (`remote.json` with `phone: true`, written by Selo Ops): for `answers/{stamp}.json`, up to 570 s, then hands it to Claude Code (a question's `answers`, a permission's allow or deny). Mode off: the hook returns at once and the dialog shows as before.
- **Never blocks:** the deadline, an error, an unreadable answer give silence and exit 0, and the dialog shows. An answer for another stamp is ignored.
- **Cleaned** when it resolves: the answer, the deadline, a `PostToolUse` on `AskUserQuestion` (answered in the dialog), and the session's turn ends sweep what is over.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.1.0.

## 2026-10-28 — selo-feed 3.0.3: a slow git never leaves a finished session at `working`

The person (2026-10-28): in Selo Ops, a finished session of ELI-FR-KOOKIZ showed « En cours ». Its Stop hook took 5.8 s and was cancelled at the 5 s timeout, before it wrote anything. Replayed, the hook takes 1.7 s on that repository when the machine is quiet: about ten sequential git commands (`git log -2000` alone 0.9 s, the dirty-files list twice). With another git client busy on the same repository it crossed 5 s, and the 4.5 s self-exit cannot fire while a synchronous git runs.

- **A Stop writes the run's phase first** (transcript and JSON only, about 0.3 s); the dirty files and the project scan, which run git, come second, in a new write.
- **The dirty-files list is computed once** per Stop and shared with the project scan.
- **A git budget:** no git command starts 0.3 s after the hook's 4 s deadline, and none runs longer than what is left. A scan cut short writes nothing rather than wrong dirty files.
- **Hook timeouts 5 s → 10 s** in `hooks/hooks.json`.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.0.3.

## 2026-10-28 — selo-feed 3.0.2: every commit of a command is recorded

The person (2026-10-28): in Selo Ops, the files of note-app's notes dashboard showed +0 −0 and no diff. The build's two stage commits were missing from the session's export. The first was a loud commit piped through `| tail -3`: its `[branch sha]` line was cut, so the hook took it for a failed commit. The second was chained with another `-q` commit in one command: the fallback on `HEAD` kept only the last one.

- **Every `[branch sha]` line** of the output counts, not only the first.
- **A commit with no such line** (quiet, or an output cut by a pipe) is found by its subject: a commit of the last 30, made in the last 10 minutes, whose subject is the first `-m` of one of the command's `git commit`s. Another session's commit landing meanwhile never matches. An output where git says it committed nothing takes none.
- **`HEAD` stays the fallback** only for a command whose subjects cannot be read (`-F`, a heredoc).
- **A blueprint's step** moves on the last commit of the command that ends a stage.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.0.2.

## 2026-10-27 — selo-feed 3.0.1: the band follows the session without the pane

The person (2026-10-27): the band's figures only loaded once the pane was opened. The export was read at the session's start (often before its `SessionStart` hook had written the file), after each turn, and every 5 s while the pane was open only.

- **Every 5 s, pane open or not**, from the session's start.
- **Half a second after each prompt and each tool call** (`prompt.submit`, `tool.call`), once the classic hooks have written the export; repeated calls make one read.
- **One read at a time:** a read asked during another runs once more when it ends, never side by side.

Machines: `claude plugin update selo-feed@selo --scope user`, then a new session. Version 3.0.1.

## 2026-10-27 — selo-feed 3.0.0: selo-ops is selo-feed

The person (2026-10-27): the export plugin and the dashboard that reads it were both `selo-ops`. The plugin is now `selo-feed` (folder `plugins/selo-feed/`, install `selo-feed@selo`); `selo-ops` is the dashboard's name alone. The workflow plugin it follows is now `selo-flow` (selo-flow 3.0.0).

- **The skills of `selo-flow`:** a prompt `/selo-flow:{skill}`, a `Skill` call `selo-flow:{skill}` and a skill base directory under `selo-flow/` open their run, as `/selo:…` did; `/selo:…` is still read, for sessions and transcripts from before 3.0.0. The next prompts it writes (a blueprint's `build`, `review`, `pilot`) and the band's buttons are `/selo-flow:…`.
- **The hooks module's state** is keyed `selo-feed`; the pane's header names `selo-flow {version} · selo-feed {version}`, read from `selo-flow@selo` and `selo-feed@selo`.
- **Unchanged:** the files it writes (`~/.claude/selo/`, `SELO_OPS_DIR`, their format): the dashboard reads them as before.

Machines: `claude plugin install selo-feed@selo --scope user`, `claude plugin uninstall selo-ops@selo --scope user`, then a new session everywhere. Version 3.0.0.

## 2026-10-27 — selo-ops 2.14.0: the recap band and pane

The person (2026-10-27), once selo-ops 2.13.0 wrote a recap per turn and per session: show it in the Claude session itself, at no token cost. Drawn by Claude Code from the export's files, never by the model; tried as a session mod, then moved here, the plugin every session already loads.

- **A hooks module** (`hooks/register.tsx`, beside the classic hooks in `hooks/hooks.json`, `"modules"`): it reads `sessions/{sessionId}.json` and `projects/{rootKey}.json` at the session's start, 0.8 s and 3.3 s after each turn (the `Stop` hook writes them), and every 5 s while the pane is open. Its state is declared in `types/index.d.ts`.
- **The band above the prompt**, always there: the toggles `--autonomous`, `--worktree`, `--no-browser` on the left, the actions on the right (Autopilot `/selo:pilot`, Mockup `/selo:mockup`, Fastlane `/selo:fastlane`, the run's next step, the pane's toggle), each filling the prompt box with its command and the toggles' flags, never sending it. Under them, the figures: the current prompt's flow (its lanes in their colours, the step), the session's diff (files added, modified and deleted, lines, from before its first commit, untracked files included), commits, tokens, the context window's share, the duration, the state.
- **The pane** (`/recap` or the band's toggle), two tabs. **Session**: one timeline, newest first, `maintenant` on top, the current prompt in a card with its steps, then each past prompt with its recap (`run.recap.text`, else `run.status`), commits and changelog entry. **Plans**: the project's blueprints (their next prompt, `pilot`, a review) and mockups (build, revise), each with a button that copies `--blueprint {file}` or `--mockup {file}`. The installed versions of selo and selo-ops in its header.
- The desktop and mobile apps get the figures and the timeline as an SVG, after the Selo design canvas "Timeline de session"; the terminal, the same in text. Its words are French, as is Selo Ops'.
- Its tests are `tests/*.test.tsx`, run by `claude plugin test plugins/selo-ops`; `node --test` keeps the `.test.mjs` ones.

## 2026-10-27 — selo-ops 2.13.0: a recap per turn and per session

selo 2.15.0 has every turn without the done footer give a `Status: {one line}`. The person wanted a recap at the end of each turn and of each session.

- **`run.status`**, set by `classifyEnd` on every turn: the footer's recap line, else the message's last `Status:` line, else the `recap` of the turn's `wrap_up` call (the desktop app's next-step box, kept at `PostToolUse` like its `ask`), else null. A turn without the line still has a recap in the desktop app.
- **`session.recap`**, built by the export, no model call: each main run, oldest first, with its request, phase and last word (`recap.text`, else `status`), the commits of the session without duplicates, and the changelog entries. Set at each `Stop`, `final: true` at `SessionEnd`, so a session closed without `SessionEnd` still has the last one.

## 2026-10-27 — selo-ops 2.12.1: a mark and its commit in one command

A fastlane run in selo-ops ran `node ops.mjs mark commit help; git commit …` as one Bash call. The `PostToolUse` hook read the mark, then returned before it looked for a commit, so the commit never reached `run.commits` and Selo Ops showed none in the session, though the done footer listed it. The mark no longer ends the handling: a command that also commits records its commit.

## 2026-10-27 — selo-ops 2.12.0: the changelog entry in the recap

selo 2.13.0 adds `.planning/changelog.md` and a `Changelog: {entry}` line to the done footer, after its commit lines. `classifyEnd` accepts that line in the footer and reads it into `recap.changelogEntry` (the entry as written in the file, `null` when the footer has none), so Selo Ops can show what the run brought in the project's own words. A run written before 2.12.0 has no such key.

## 2026-10-27 — selo-ops 2.11.0: `--{name}` options read

selo 2.12.0 writes a prompt's options as `--{name}` (` --autonomous`, ` --iterate`, ` --stage N`) instead of ` — {name}`. `parsePrompt` reads both forms for a run's `mode` and `step`, so a session started by an older Selo Ops or before selo 2.12.0 still gets its mode; a blueprint's `pilot` prompt is now written `--autonomous`.

## 2026-10-26 — selo-ops 2.10.0: the models from the person's settings

selo 2.8.0 moves the models out of `selo.yaml` into the person's `SELO_MODELS` and `SELO_MODEL_{ROLE}`; `scripts/manifest.mjs` is its copy. The project file's `manifest.preset` and `manifest.models` keep their shape and now carry the person's settings as the exporting process sees them: the hooks run with the session's `env`, but `ops.mjs scan` from a bare terminal sees the defaults unless the shell has them. `docs/revamp-2.0.0/ops-export.md` (§4) says so.

## 2026-10-26 — selo-ops 2.9.0: each checkout's mockups

Selo Ops' new « Nouvelle session » window offers to build a validated mockup (`/selo:pilot {request} — mockup {file}`, selo 2.7.0). It never runs git and reads only the export, so it cannot tell a mockup waiting to be built from one already built and committed.

- **`mockups: [{ file, title, validated, committed }]`** in the project file, one per `.planning/mockups/*.html` of the checkout, sorted by name; a worktree gets its own list, as blueprints do. `title` is the `<title>` text, else the file name; `validated` is selo's mark, `<meta name="selo:mockup" content="validated">`, looked for in the first 8 KB only (where selo 2.7.0 puts it); `committed` is false when git lists the file untracked, modified or staged (the same `changedPaths` that counts `changedCount`). Selo Ops shows `validated && !committed` as « maquettes à construire ».
- Read on every rescan (a commit, a `Stop`, `ops.mjs scan`), so a validation is seen at the end of its turn. A new field read leniently: `schemaVersion` stays 1.
- `docs/revamp-2.0.0/ops-export.md` (§4, the `Mockup` type) follows.

## 2026-10-25 — selo-ops 2.8.0: `pilot` replaces `autopilot`, its mode as the prompt says it

selo 2.6.0 replaces `/selo:autopilot` with `/selo:pilot`: interactive without a suffix, the old autopilot with ` — autonomous` (`docs/revamp-2.6.0/proposal.md` §3.2). The export carries the prompt's facts, nothing derived (the person: « toutes les données telles quelles, pas d'interprétation »).

- **`SKILLS.pilot`**, a lane skill, `flow: "pilot"`; `autopilot` is no longer a selo skill, so `/selo:autopilot` opens a `free` run. A run exported before keeps `flow`/`lane` `autopilot`, and is still read as an orchestrator (forward-only: `schemaVersion` stays 1).
- **`mode: "autonomous"`** when a selo skill's prompt carries ` — autonomous` (a `pilot` run, and a subagent's step); `iterate` stays the fastlane's.
- **The orchestrator rules** (« it stands for its subagents »: their skill, step, marks and commits taken by the main run) key on `flow === "pilot" && mode === "autonomous"`, or the old `autopilot` flow. An interactive pilot runs its lane in the main run: `flow: "pilot"`, `skill: "fastlane"`, no takeover; its build's stage commits still move its step.
- **`next.autopilot` becomes `next.pilot`**: `/selo:pilot {file} — autonomous`.
- `scripts/manifest.mjs` copied over: selo 2.6.0 removes the `routing` key. `docs/revamp-2.0.0/ops-export.md` (§5.1 `lane`, `flow`, `skill`, `mode`, `next`; §5.2) follows.

## 2026-10-24 — selo-ops 2.7.1: the manifest's routing key

selo 2.5.0 adds `routing` to `selo.yaml`: `scripts/manifest.mjs` is copied over (it knows the key, so a project that sets it gets no unknown-key warning). Nothing the export writes changes: a fastlane started by the session under `routing: auto` is read through the Skill tool, as before.

## 2026-10-24 — selo-ops 2.7.0: a fastlane's iterate mode, as a field

Selo Ops showed a `/selo:fastlane … — iterate` run as iterating only when `request` held ` — iterate`, and `request` is cut at 200 characters: a long request lost it and showed as a plain fastlane. A run now has `mode`: `iterate` when a fastlane's prompt carries ` — iterate`, read from the whole text before the cut, else null; set with the run's first fastlane (the prompt, the Skill tool, a short command), then fixed. `docs/revamp-2.0.0/ops-export.md` gets `mode`, the `mockup` skill in §5.1 and §5.2, and decision 32. Forward-only: `schemaVersion` stays 1; a run written before has no `mode`.

## 2026-10-24 — selo-ops 2.6.0: the mockup skill

selo 2.4.0 adds `/selo:mockup`: `SKILLS` gets it as a tool skill (`skill: "mockup"`, `flow` stays `free`), so a session started with it is no longer read as a free prompt. `/selo:fastlane … — iterate` is a fastlane: `flow: "fastlane"`, nothing new to read.

## 2026-10-23 — selo-ops 2.5.0: flow, skill and trail on each run; the short command read

A run's `lane` mixed how the work is driven with the skill running, and its `step` a skill's name with a build's position, so Selo Ops derived both. And a session started with the short `/fastlane …` was exported `free`: the hook gets the prompt raw, `parsePrompt` only matched `/selo:`, and a skill loaded as a command fires no Skill tool. The hook now computes the properties Selo Ops reads as is (`docs/revamp-2.0.0/ops-export.md` §5.1, decision 31): `flow` (`free`, `fastlane`, `blueprint`, `autopilot`; set by the run's first lane skill, then fixed: a blueprint then its build in two runs are both `blueprint`), `skill` (the selo skill running now, an autopilot's being its subagent's; a tool skill replaces a lane's until the run's next mark or done footer), `step` (`stage:N`, `review`, `merge`, else null: no lane name any more), and `trail`, an entry `{ at, skill, step, substep, phase }` at each change of one of the four, 50 kept, `trailCut` once some were dropped. One map, `SKILLS`, replaces `LANES`. A short command is read from the run's first transcript rows at its first tool call (the `PreToolUse` matcher is now every tool, any other call leaving on the session file before the lock) or at its `Stop`; `/selo:{name}` is taken, `/{name}` only when the skill's base directory is the selo plugin's: a project's own `.claude/skills/fastlane` stays `free`. A short `/{name}` prompt no longer answers the run it follows. The Skill tool's short name (`fastlane`) counts too. `/selo:run` is `skill: "run"`. `lane` is still written, deprecated, for one version. Forward-only: `schemaVersion` stays 1; a run written before has no `flow`, `skill` nor `trail`.

## 2026-10-23 — selo-ops 2.4.0: subagent usage read, their title and prompt, the lead's context, the breakdown's figures

Every subagent run had a zero usage, `settled: true`: in session 0d213aa8, an Explore run on Haiku (3 calls over 15 rows) read `calls: 0`, `byModel: []`, `tools: []`, and the session's `usage` counted the lead only. `readUsage` skips sidechain rows, meant for a main slice; every row of a subagent's own transcript is one. The SubagentStop read now passes `sidechain: true`; the test fixture had no `isSidechain`, so it never caught it. Selo Ops' usage panel also needs what a subagent was asked: its run gets `prompt` (300 characters) and `requestedModel`, and `task` is set from its `agent-{id}.meta.json` `description` (which also fixes two calls of one type swapping tasks). The session gets `context` (`tokens`: the last call's context; `model`; `baseline`: the first call's four token kinds), and each main run and the session's totals get `usage.sizes`, the characters each group added (conversation, shell, files, web, agents, skills, app, `mcp:{server}`, other): the raw input of the kookiz-usage mod's « Répartition », which Selo Ops weights itself (the export keeps raw counts only). Forward-only: `schemaVersion` stays 1; a session written before keeps its zero subagent runs.

## 2026-10-23 — selo-ops 2.3.0: the next steps a turn proposes, in the export

A step's next prompts lived in code blocks above the done footer: the export did not keep them, and `resumePrompt` only covers a selo blueprint. In session db28073d (a project with no `selo.yaml`), the `/build` of the blueprint just committed was lost: `resumePrompt: null`. selo 2.3.0 moves them into the footer, one `` Next: {summary} · `{prompt}` `` line each; `classifyEnd` now reads them into the run's new field `next`, `[{ text, prompt }]`, in order (`[]` outside `job-done`). A `Next:` line without its prompt in backticks is no footer line. `resumePrompt` is unchanged. Forward-only: `schemaVersion` stays 1, a run written before has no `next`.

## 2026-10-23 — selo-ops 2.2.3: no empty run on a hand-back as the hook gets it

The UserPromptSubmit hook gets a hand-back as the queued block alone (`<agent-message from="…">…</agent-message>`, no `Another Claude session sent a message:` preamble), not as the transcript shows it. `handBackFrom` stripped the prompt's leading wrapper tags first, and so dropped that block whole: no `from`, no hand-back. After the run's Stop (`turn-ended`), the prompt then opened an empty `free` run that became `current` (`request: ""`, « Demande non lisible dans l'export »), in session 7ef9eb1e of an autopilot waiting on a background Explore agent. 2.2.2's test passed a working run, kept by the answer rule. `handBackFrom` now finds the block on the raw prompt and strips the wrappers only from what is left. Sessions written by 2.2.2 and earlier keep their empty runs.

## 2026-10-23 — selo-ops 2.2.2: no empty run on a hand-back with the harness's trailing paragraph

Claude Code now follows a subagent's `<agent-message>` hand-back with a paragraph of its own (`That "other Claude session" is an agent working inside this same session…`). 2.2.1 read it as the person's text and opened an empty `free` run (`request: ""`, shown as « Demande non lisible dans l'export ») at each hand-back of a runner or a reviewer. `handBackFrom` now drops that paragraph too, only its own line: any text after it still makes the prompt the person's. Sessions written by 2.2.1 and earlier keep their empty runs.

## 2026-10-23 — selo-ops 2.2.1: the session file says which version wrote it

A session file carried no version: a reader could not tell a file of 1.0.0 from one of 2.2.0. Its new field `writtenBy` is the version of `selo-ops` that wrote it, set at every write (null if `plugin.json` is unreadable). Forward-only: `schemaVersion` stays 1. The project file already has it, as `selo`.

## 2026-10-22 — selo-ops 2.2.0: what each run consumed, and no empty run on a background subagent's end

Selo Ops showed what a session does, not what it costs nor on which models it ran (`docs/revamp-2.2.0/proposal.md`). The version jumps from 1.0.0 to 2.2.0 to align with `selo`, released with it. Forward-only: `schemaVersion` stays 1, a 1.0.0 reader ignores the new fields.

- **Run usage.** Each run gets `usage`: API calls (deduplicated by message id), tokens per kind (`input`, `cacheRead`, `cacheWrite`, `output`), per model (`byModel`, most tokens first: a subagent run's real model is its first row), tools called by name (the advisor as `advisor`), skills loaded and how (`tool`, `command`, `preloaded`), and for a main run one row per prompt the person typed (the latest 50). Read from the transcript by `scripts/usage.mjs`, ported from the session-debug mod's aggregate, raw counts only. Null until the run's first `Stop` (main run) or `SubagentStop` (subagent run).
- **Settling.** A main run read at `Stop` may miss its last message (`settled: false`); it is read again when the next main run opens and at `SessionEnd` (`settled: true`). A turn stopped by Esc fires no `Stop`: the same read catches it. Each main run keeps `transcriptFrom`, the transcript's size at its prompt, and reads its own slice only; a run of 1.0.0 has none and gets no usage.
- **Session totals.** `usage` of the session sums every run's, subagents included, moved by the difference at each read; a run dropped past the 100 kept still counts.
- **Cost.** The slice is read before the session's lock, then applied under it only to the run it was read for (same id and `transcriptFrom`): a concurrent hook never waits on a read. Only `"type":"assistant"` and `"type":"user"` lines are parsed; a slice over 32 MB is read from its last 32 MB, flagged `partial: true`. A hook whose read used up its time writes nothing; a read that failed before the lock is done under it, so a new run always gets its `transcriptFrom`.
- **What is no prompt, no skill.** An Esc marker (`[Request interrupted by user…`), a subagent's hand-back and a built-in or local command (`/compact`, `/model`, `/clear`: after a `<local-command-caveat>` row or before a `<local-command-stdout>` row) are not prompts; such a command is no skill either. A row written twice (same `uuid`) is read once.
- **Fix: a background subagent's end opens no run.** Its result comes back as a prompt holding nothing but `<task-notification>` blocks: 1.0.0 opened an empty `free` run (`request: ""`, shown as « Demande non lisible dans l'export ») and the person's run lost its place as `current`. It now keeps the main run, as a subagent's `<agent-message>` hand-back does. A hand-back is now recognised after the harness's blocks and its `Another Claude session sent a message:` preamble too: 1.0.0 matched it only at the start of the prompt, and opened a run after a `Stop`. Sessions written by 1.0.0 keep their empty runs.

## 2026-10-22 — selo-ops 1.0.0: the ops export in its own plugin, every session exported

The export left `selo` (2.1.0) for this plugin, enabled once at user scope, so that every Claude Code session reaches Selo Ops, in a selo project or not (`docs/revamp-2.0.0/ops-plugin.md`).

- **Plain roots.** A `cwd` with no `selo.yaml` up the tree has its git top level as its root (a worktree is its own), else the `cwd` itself. Its session file carries `selo: false` (`true` in a selo project; a new field). Its runs are all `free`, a `/selo:` prompt included; marks, blueprint paths, sheets and `Spec:` lines are ignored. A prompt that answers the run (a commit's yes) still keeps it.
- **Closing a plain root.** No done footer there: `not-done` is never a blocker; `pending-commit`, `question`, `dirty-files`, `background-tasks` and `subagents` stay.
- **Plain root's project file.** Git counts only (`repo`, `branch`, `aheadCount` against `main`, `unpushedCount`, `changedCount`), `manifest: null`, empty `sheets` and `blueprints`, and `error: null`: a repository without selo is not a broken project.
- **Header field `selo`** of a project file: the version of the plugin that wrote it, `selo-ops`' from now on. Selo Ops reads `selo`'s version from `installed_plugins.json`.
- `scan {root}` works on a plain root too.

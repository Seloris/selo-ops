---
description: "api — « File de merge »: the landing entries, a landing, a release train, Selo Ops' own landings. Use when changing the files it covers."
paths:
  - "api/src/features/projects/projects.{automerge,land,landings,onbase}.ts"
  - "api/src/features/sessions/sessions.landings.ts"
  - "api/test/projects/projects.{landings,onbase}.test.ts"
  - "api/test/projects/projects.stalls.routes.test.ts"
  - "api/test/sessions/sessions.landings.test.ts"
  - "api/test/sessions/sessions.train.routes.test.ts"
---

# api — « File de merge »: entries and landings

- **An entry** (`project` BR-07, `projects.landings.ts`) is `{git common dir}/selo/landings/*.json`, read on each request; a bad one is named in `skippedFiles`. Selo Ops deletes it at most (`removeEntry`): its status is never written, `landing.mjs` takes a `landing` or `failed` one as it is.
- Orphan: git records no worktree at its `path` (`worktrees/*/gitdir`, plain fs, no git process), unless it was freed for its test. Paths compare through `pathKey` (forward slashes, lower case on Windows). A route takes a strict `{worktree}` name found among the entries, never a path.
- **« Is this work on the base branch »** has one answer, `projects.onbase.ts` (`project` BR-16, BR-17, `session` BR-91), from the commits: an ancestor of the base branch; else its subject on a commit received since with the same content (a folded changelog fragment counts, `isFolded`); else, for a commit `session_landings` holds, a commit of its subject received during that landing session that changes every file the work changed. A worktree is removed on it: a doubt (git failing, a landing session gone from the export, two works of one subject in a train) is never « landed ». The tickets' steps read it through `isWorkOnBase`, kept 30 s, `null` when git cannot say.
- **One way to land** (`projects.land.ts`): « Merger », a train, the dev agent's `land` and Selo Ops' own all go through `assertLaunchable`. Refused: orphan, guided review (`guided-reviews.md`), held (`reviews.md`), waiting for its test (`test-queue.md`), then by status:
  - « Prêt », or stalled `interrupted` (`stallOf`, `project` BR-17); « Échec » on its own, never in a train; `409 landing_on_base` when already there.
  - `409 landing_launched` when `session_landings` holds that worktree path and sha (BR-49, the entry's `isLaunched`); a train's entry, or a « Échec » one, counts as launched only while its session runs.
  - `409 landing_running` while another landing session of the project runs (`isLandingRunning`): one at a time.
- **A train** (`session` BR-56): 2 to 50 worktrees, oldest `readyAt` first, one `session_landings` row per entry; one that cannot land refuses them all.
- The command (`landingCommandOf`) is `/selo-flow:pilot land {worktrees} --yes` between the project's `node scripts/land.mjs before` and `after`.
- Once the landing started, never before (a refused one stops nothing), the CLI sessions of its worktrees whose turn ended are stopped (`stopInWorktrees`, `session` BR-26), so that their process no longer holds the worktree when it is removed.
- **Selo Ops' own landings** (`settings` BR-35, `createAutoLanding`): « Merge » at « Seul quand rien n'attend », the oldest entry nothing holds; a refusal is logged once. The old « Merge automatique » (`app_settings`' `automerge`) is only read, as that setting's value until it is saved.
- **The commits a landing received** (`session` BR-56, `firstParentLog`, `landedCommitsOf`): one `git log --first-parent` of `refs/heads/{baseBranch}` (its base checkout's `selo.yaml` first, `project` BR-15), kept 30 s, cut to the landing's window (its first `linkedAt` to its export file's `writtenAt` or the next landing's start); a recorded commit of a landed subject, an entry's or `chore(release): `, gives way to it. git failing keeps the recorded ones.
- Tests: real temporary repositories, `GIT_COMMITTER_DATE` for the landing's window.

---
description: "api — « Nettoyer » and Selo Ops' own cleanup of the worktrees. Use when changing the files it covers."
paths:
  - "api/src/features/projects/projects.{cleanup,onbase}.ts"
  - "api/test/projects/projects.cleanup.routes.test.ts"
  - "api/test/projects/projects.sweep.test.ts"
---

# api — « Nettoyer »

`workbench` FR-59, `project` BR-16, BR-18. It deletes work: a doubt keeps the worktree.

- Offered: the worktrees of `git worktree list --porcelain` directly under `.claude/worktrees/` (one made elsewhere is the person's) whose commit `isLanded` (`landings.md`), a detached project's companion side too. Skip reasons: `skipOf`. The size walk: links never followed.
- `clean` takes the names shown, never a path, and reads them again; `409 landing_running` before and after that read.
- Removal: `git worktree unlock` only for a Claude Code lock whose pid ended, `git worktree remove`, never `--force` (4 at a time); then `git update-ref -d refs/heads/{branch} {sha read}` one by one (`packed-refs.lock`): a branch moved since is kept (`branch_kept`). The companion's worktree goes first, else git's record of it stays behind.
- Selo Ops' own pass (`createWorktreeSweep`, run only in Selo Ops' base checkout: `push.md`): the same `clean` on every worktree with no skip reason, each project due at once, then every 10 minutes and 5 s after its landing session ended (its process outlives it a little), never while one runs, unless `autoCleanup` is `false`. It alone removes the empty folders git lists as no worktree, unchanged for an hour (a younger one may be a worktree being made), by `rmdir`, which refuses one not empty.
- Tests: real temporary repositories, `tick()` by hand. Demo: `seedLandedWorktrees`.

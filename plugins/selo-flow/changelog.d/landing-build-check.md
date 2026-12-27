minor: a landing never leaves the base branch with code that does not compile (Selo Ops #323)

Two works could each pass their suites and their build, merge without a git conflict, one dropping an import the other uses, and break the base branch: after a sync, only the `test` commands ran again, which check no types, and `land` built nothing.

- **`landing.mjs land --yes` builds before it lands** (`rules-landing.md`, **The build check**): when the base branch moved since the work was last built (`builtOn` on its entry), the branch is resynced and the `build` of each touched component, and of those that consume its contract, runs in the work's worktree, packages behind their lockfile installed and `prepare` run first. In a train, each work is built on those landed before it. Never in the base checkout; nothing when the base did not move; a component with no `build` is said (`noBuild`). Detached projects too.
- **A build that fails, exit 8**: the base branch does not move, the entry is `failed` with the compiler's error, and the train goes on, but for a branch that holds the failed work's commit (`skipped`). The landing session fixes it in the worktree, `git add`s it, and `resync` puts it in the work's commit.
- **`landing.mjs finish`** names the `build` to run beside each suite the merge made due, a contract's consumers included.
- When there is something to build, any tracked edit in the worktree, or an untracked file in a component to build, now stops the landing (exit 5): the build would read what does not land.
- A worktree freed or gone is made again even when an ended Claude session left it locked; a leftover folder holding a file git does not know is never deleted (exit 5).

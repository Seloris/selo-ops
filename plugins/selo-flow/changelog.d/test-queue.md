minor: a registered branch tested in the main checkout before its landing (Selo Ops #306)

A project whose app runs only in its main checkout (fixed ports, one database) cannot be tested from a worktree: the person tested after the merge, on the base branch, or by moving the branches by hand, and a fix made there registered the repository's folder as a new work.

- **`landing.mjs`**: `free` and `restore {worktree}` (the worktree removed, never forced, and made again on its branch), `test` and `untest {worktree}` (the main checkout put on the branch itself, updated with the base branch and squashed again; put back on the base, `--abort` undoing an update). `add` and `resync` from the main checkout on a registered branch keep the entry's worktree, path, rank and message, the commits made on top folded in with their `Spec:` ids and the commit the work's session registered kept as `workSha`. `resync` makes a missing worktree again instead of refusing. `land` checks under its lock that the checkout is still on the base branch.
- **`manifest.mjs`**: a home in the vault is read in the main checkout's `.selo/` while a test put the companion's worktree there; the vault never changes branch.
- **`rules-landing.md`**, **A branch under test**: the update's conflict and a correction, in that checkout. **`rules-worktree.md`**: during a test, a worktree is made from `refs/heads/{baseBranch}`, never by the session's tool, which may start from the tested branch.

Version {version}.

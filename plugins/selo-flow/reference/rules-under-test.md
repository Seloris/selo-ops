# Rules: a branch under test

Read with `rules.md` when the main checkout is on a branch under test, or a session settles its update's conflicts. The landing itself is `rules-landing.md`.

## A branch under test

A project whose app runs only in its main checkout tests one registered branch at a time there, before its landing (Selo Ops' « File de test », `project` BR-56 to BR-64). The main checkout is then on the branch itself, not on `baseBranch`. **You are in that case** when `git rev-parse --git-dir` and `--git-common-dir` give the same folder, the branch is not `baseBranch`, and `landing.mjs list` has an entry for it. Selo Ops runs the four commands on the person's clicks; no session runs `test` to start one, nor `untest`:

- `free {worktree}` removes the entry's worktree (and its companion's), the branches kept, never forced; `restore {worktree}` makes it again, same path, same branch.
- `test {worktree}` puts the main checkout on the branch, merges `baseBranch` into it, squashes it again and registers it. A detached project: a `.selo/` clone switches with it; the vault never does, the checkout gets the companion's worktree at `.selo/`, which the manifest's `home` and `companion` then name.
- `untest {worktree} [--abort]` puts the checkout back on `baseBranch`; `--abort` undoes an update not finished.

Exit codes as `land`'s (`rules-landing.md`, **The landing**, step 4); a refusal prints its `reason`, with `files` (`{file, change}`) or `conflicts`.

**A session in that checkout** is one of two, and lands nothing:

- **The update's conflict** (`test` exit 3, the checkout mid-merge): resolved as `rules-landing.md` **Conflicts** says, in this checkout (a `.selo/…` file in `.selo`), a business choice asked of the person; the touched suites; every file `git add`ed, no commit; then `landing.mjs test {worktree}` again, which concludes the merge, squashes and registers.
- **A correction** (a problem the person found): the lane runs as in a worktree, on this branch, with these differences: no ` --worktree`, no sync with `baseBranch`, no squash by hand, no changelog entry of its own (the work's fragment, named after the entry's worktree, is edited only when the fix makes it wrong). It commits on the branch, a `Spec:` line on each commit as usual, its browser test, claimed from this checkout, runs under the branch's own turn, or waits while the instance is lent (`rules-run.md`, **The one instance**); it leaves nothing uncommitted, then `landing.mjs add {root} --base {baseBranch}` from the root: the commits are folded into the work's one commit, under its own message, their `Spec:` ids joined. The report ends there: the branch waits for the person's next test.

patch: a landing session stays in the base checkout (Selo Ops #309)

A train of two worktrees landed only its first: the second had a duplicate id, renumbered and registered again as the rules say, then the session ran its suites with `cd {worktree} && …`. Claude Code keeps the folder a command ends in, so the session was moved into the worktree and told not to go back to the base checkout, the only place `land` runs from. The second work, ready, waited for another landing.

- **`rules-landing.md`**, **Who lands**: the landing session never moves into a worktree; no `cd` nor `Set-Location` into one; what must run there goes through `runner`, `git -C` or a Bash subshell. One that moved anyway says which names are left and why, and gives their landing prompt. **Conflicts** and `pilot`'s **Land** point to it where they send the session to a worktree.
- `landing.mjs` is unchanged: `land` is still refused outside the checkout of the base branch.

Version {version}.

minor: a work branches from its target branch and lands on it

Selo Ops' ticket #259 lets a project's works land on a branch other than its base (its blueprint `2026-12-14-branch-track.md`): `SELO_TARGET` was read but nothing honoured it, every worktree started from the base branch and landed on it.

- **The target** (`rules-worktree.md`, **The target branch**): `pilot … --target {branch}` (Selo Ops' « Branche cible », this launch only), else `SELO_TARGET`, else the base branch; a bad name or a missing local branch stops. A target other than the base makes `pilot` add ` --worktree`; the worktree is created by `git worktree add … refs/heads/{target}` (the session's worktree tool branches from the base only), and the target recorded on its branch, `git config branch.{branch}.seloTarget`, which every later step reads, in any session.
- **The work's range, sync, squash and entry** name the target: `{target}..HEAD` for the review (`build`, `fastlane`, `review`), `git merge refs/heads/{target}`, `git reset --soft refs/heads/{target}`, `landing.mjs add --base {target}` (`rules-landing.md`). The landing runs from the checkout that holds the target (`landing.mjs land` already refused any other; `pilot land` says so); a checkout on the person's target commits as on the base branch.
- **`landing.mjs land --yes`** runs the components' `land` commands only for an entry on the manifest's base branch: a target gets no version, its plugin fragments ride to the base with the person's merge. Tests in `landing.test.mjs`.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version {version}.

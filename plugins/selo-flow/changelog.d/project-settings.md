minor: nine flow settings, SELO_MODE split into SELO_COMMITS and SELO_MERGE

Selo Ops' ticket #259 gives each project nine flow settings and four presets (its blueprint `2026-12-14-project-settings.md`): the one `SELO_MODE` mixed two approvals a person wants apart (commit without asking, yet choose the landing), and the review, worktree, target-branch and reflection choices had no place to live.

- **`settings.mjs`** prints `commit` from `SELO_COMMITS` (`auto` · `ask`) and `land` from `SELO_MERGE` (`auto` · `ask`), each falling back on its own to `SELO_MODE` while it is absent (`manual` asks both, `supervised` commits without asking, `auto` asks neither); `mode` still prints `SELO_MODE`. New keys: `worktree` (`SELO_WORKTREE`: `always` · `never`), `review` (`SELO_REVIEW`: `useful` · `always`), `codeReview` (`SELO_CODE_REVIEW`: `no` · `open` · `useful` · `always`), `target` (`SELO_TARGET`, a branch name, else `null`: the base branch) and `reflection` (`SELO_REFLECTION`: `notes` · `propose` · `off`); an absent or unknown value reads as its default. Tests in `settings.test.mjs`.
- **`pilot`** reads the settings once, before ` --worktree` is resolved, and passes them to its steps as options; `worktree: always` adds ` --worktree` to a prompt without it (never on `land`, nor from a worktree).
- **The rules** decide on `commit` and `land`, no longer on `SELO_MODE` (`rules.md` **Settings**, `rules-autonomous.md`, `rules-worktree.md`, `rules-landing.md`, `rules-single-commit.md`, `rules-orchestrator.md`, `fastlane`, `docs/cheatsheet.md`, `docs/manifest.md` **Flow settings**). `review`, `codeReview`, `target` and `reflection` are honoured by the next blueprints of #259.

Projects: `claude plugin update selo-flow@selo --scope project`, then a new session. Version {version}.

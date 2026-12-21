<!-- selo:begin detached -->
## A detached project

Selo's files live in `.selo/{{folder}}/`, this project's folder of `.selo/`, the person's shared companion (`{{companion_remote}}`), a repository of its own on the branch `{{folder}}/{{base_branch}}`, left out of the project's versioning (selo's `rules.md`, « A detached project »). Every path above given from the root (`selo.yaml`, `.planning/…`, `.claude/rules/…` as `rules/…`, a component's `CLAUDE.md` as `components/{name}.md`) is under `.selo/{{folder}}/`; the team's own files are never written by selo.

- **The project's commits**: code only, in « Team commits » below; no `Spec:` nor `Code:` line, no selo file (the commit hook refuses them).
- **The companion's commits**: selo's files and conventions, `git -C .selo add {paths}`, `git -C .selo commit --only -m "{subject}" -m "{body}" -- {{folder}}/{paths}`, this folder's files only (the commit hook refuses another path); after a project commit, the body ends with `Code: {its short hash}`.
- **Worktrees**: `node ${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs companion {worktree path}` adds `{worktree}/.selo`; commit it before leaving, remove a worktree only through selo.

## Team commits

{{team_commits}}
<!-- selo:end detached -->

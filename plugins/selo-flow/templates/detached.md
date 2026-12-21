<!-- selo:begin detached -->
## A detached project

Selo's files live in `{{home}}/`, this project's folder `{{folder_path}}/` of `{{companion}}`, a repository of the person's own (`{{companion_remote}}`) on the branch `{{branch}}`, left out of the project's versioning (selo's `rules.md`, « A detached project »). Every path above given from the root (`selo.yaml`, `.planning/…`, `.claude/rules/…` as `rules/…`, a component's `CLAUDE.md` as `components/{name}.md`) is under `{{home}}/`; the team's own files are never written by selo. Under `planning: project` in `selo.yaml`, `.planning/…` stays at the root, the project's own.

- **The project's commits**: code only, in « Team commits » below; no `Spec:` nor `Code:` line, no selo file (the commit hook refuses them). Under `planning: project`: its `.planning/…` and its `Spec:` line too, never a `Code:` line.
- **The companion's commits**: selo's files and conventions, `git -C {{companion}} add {paths}`, `git -C {{companion}} commit --only -m "{subject}" -m "{body}" -- {{folder_path}}/{paths}`, this folder's files only (the commit hook refuses another path); after a project commit, the body ends with `Code: {its short hash}`.
- **Worktrees**: `node ${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs companion {worktree path}` adds `{worktree}/.selo`, where the home is `.selo/{{folder_path}}/`; commit it before leaving, remove a worktree only through selo.

## Team commits

{{team_commits}}
<!-- selo:end detached -->

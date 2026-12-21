# setup detached

`/selo-flow:setup detached` sets up a team repository as a **detached project** (`rules.md`, **A detached project**): the person works with selo, the team sees no file, no commit line and no convention of it. Everything selo writes goes to `.selo/`, a repository of its own; the project's tracked files, its `.claude/settings.json`, `.gitignore`, `package.json` and `docs/` are never written. No skeleton, no skin, no launcher's shortcut: application files are the team's.

## 1. Refuse first

Stop, saying why, when the checkout already holds a `selo.yaml`, a `.selo/`, a `factory.yaml` or a `selo-flow.yaml` (an attached project is never turned into a detached one), when it is not a git repository with at least one commit, or when the session runs in a worktree (`git rev-parse --git-dir` differs from `--git-common-dir`): a detached project is set up from its base checkout.

## 2. Look around and interview

As the full setup's steps 1 and 2 (`SKILL.md`), with these changes:

- Round 1 adds:
  - **The companion**: the URL of the private repository that holds selo's files (recommended: a new private repository on the team's host, named `{name}-selo`, made by the person), or none: `.selo/` is created with `git init` and the person adds the remote later.
  - **Team commits**: the subject convention of the project's own commits, read from `git log --format=%s -30` and any `CONTRIBUTING`, `.gitmessage` or commitlint file (recommended: the convention observed, with two real subjects as examples), and whether a body is used. It fills « Team commits » in `.selo/CLAUDE.md`.
- Round 2 asks no skin and copies no skeleton; a stack pack gives only its template for the component's instructions. The route scan is offered as usual.

## 3. Write

In this order, every file with its exact content (the Write tool):

1. **The companion.** With a URL: `git clone {url} .selo` (an empty repository clones empty: fine); without: `git init -b {baseBranch} .selo`. Then the companion must have a branch named after the project's `baseBranch`, checked out (every selo worktree's companion branches from it, `landing.mjs companion`): `git -C .selo checkout {baseBranch}` when it exists, else `git -C .selo checkout -b {baseBranch}` (from the clone's own branch when it has commits, a remote's `main` for a project based on `develop` included). `manifest.mjs` warns while it is missing.
2. **The exclude lines**, once each, appended to the project's `.git/info/exclude` when missing (never `.gitignore`): `.selo/`, `.claude/worktrees/`, `.claude/local/`, and the root-level selo paths, so a stray copy written at the root is never staged: `/.planning/`, `/selo.yaml`, `/VERSION`, `/selo-run.mjs` (a file of those names the team already tracks stays tracked: an exclude line only hides untracked files; the commit hook refuses it in a project commit anyway). Then `git status --porcelain` must not list `.selo`: it would enter the team's history.
3. **Under `.selo/`**, the full setup's files at their place under the home (`rules.md`, **A detached project**, **Paths**):

| File | From | Notes |
|---|---|---|
| `.selo/selo.yaml` | `templates/selo.yaml` | as in the full setup. |
| `.selo/CLAUDE.md` | `templates/CLAUDE.md`, then `templates/detached.md` | the template's blocks, then the `detached` block right after the `workflow` block: `{{companion_remote}}` the URL (none: `no remote yet`), `{{team_commits}}` the convention agreed (format, examples, body or not). An existing team `CLAUDE.md` is never merged nor moved: it stays the team's. |
| `.selo/components/{name}.md` per component | the pack's `templates/{kind}.CLAUDE.md`, else `templates/component/CLAUDE.md` | the component's instructions; its `CLAUDE.md` under its path, if the team has one, is left alone. |
| `.selo/rules/planning.md`, `.selo/rules/memory.md` | `templates/rules/` | as is. |
| `.selo/selo-run.mjs` | `templates/selo-run.mjs` | as is: `node .selo/selo-run.mjs` from the root. |
| `.selo/.planning/technical-debt.md`, `ideas.md`, `changelog.md` | the templates | as in the full setup; page stubs of a route scan under `.selo/.planning/pages/`. |
| `.selo/.claude/local/test-logins.example.md` | `templates/test-logins.example.md` | only when a component has `logins`; the logins file itself stays at `.claude/local/`, excluded. |

4. **The person's user settings**, never the project's: the plugin enabled and its permissions in `~/.claude/settings.json` (`templates/settings.json`'s `permissions`, `extraKnownMarketplaces` and `enabledPlugins`, merged as JSON, nothing removed). Show the merge and write it on the person's yes; a refusal leaves the lines in the report for them to add.

## 4. Verify

`node ${CLAUDE_PLUGIN_ROOT}/scripts/manifest.mjs` from the root: `detached: true`, `home` the `.selo/` folder, every component's `file` under `.selo/components/` and no `missingFile`. `git status --porcelain` in the project shows nothing selo wrote. A component's `build` and `test` run only when the person asks (the code is the team's, already green or not).

## 5. Commit

One commit, in the companion only, on the person's yes, its message in a code block: `git -C .selo add {files}` then `git -C .selo commit --only -m "tools(tooling): selo setup (detached)" -m "{body}" -- {files}` (the body lists the files and ends with `Spec: none (tooling)`); the route scan's stubs a second companion commit on the same yes, as in the full setup. Nothing is committed in the project's repository. Never push either repository: the report reminds the person to push `.selo/` to its remote themselves. Then the full setup's next prompts, the launcher as `node .selo/selo-run.mjs`, and one line: a new session loads the plugin's hook, which gives `.selo/CLAUDE.md` to every session.

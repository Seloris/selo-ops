# setup detached

`/selo-flow:setup detached` sets up a team repository as a **detached project** (`rules.md`, **A detached project**): the person works with selo, the team sees no file, no commit line and no convention of it. Everything selo writes goes to `.selo/{folder}/`, this project's folder of the person's shared companion cloned at `.selo/` (`project` BR-28), a repository of its own; the project's tracked files, its `.claude/settings.json`, `.gitignore`, `package.json` and `docs/` are never written. No skeleton, no skin, no launcher's shortcut: application files are the team's.

## 1. Refuse first

A checkout that holds a `selo.yaml` (an attached selo project) is converted: **Converting a selo project**, below, instead of steps 2 to 5. Stop, saying why, when the checkout already holds a `.selo/`, a `factory.yaml` or a `selo-flow.yaml` (a 1.0 project: `/selo-flow:setup update` first), when it is not a git repository with at least one commit, or when the session runs in a worktree (`git rev-parse --git-dir` differs from `--git-common-dir`): a detached project is set up from its base checkout.

## 2. Look around and interview

As the full setup's steps 1 and 2 (`SKILL.md`), with these changes:

- Round 1 adds:
  - **The companion**: the URL of the person's shared companion, the private repository that holds each of their detached projects in a folder of its own (recommended: the one they already use; for a first, a new private repository on their host, named `selo-companion`, made by the person), or none: `.selo/` is created with `git init` and the person adds the remote later.
  - **The folder**: the project's folder in it, recommended: the name of the project repository's folder (`cookies` for `C:/dev/cookies`); one git branch segment, no `/`, not starting with `.` (it also names the project's branch, `{folder}/{baseBranch}`).
  - **Team commits**: the subject convention of the project's own commits, read from `git log --format=%s -30` and any `CONTRIBUTING`, `.gitmessage` or commitlint file (recommended: the convention observed, with two real subjects as examples), and whether a body is used. It fills « Team commits » in `.selo/CLAUDE.md`.
- Round 2 asks no skin and copies no skeleton; a stack pack gives only its template for the component's instructions. The route scan is offered as usual.

## 3. Write

In this order, every file with its exact content (the Write tool):

1. **The companion.** With a URL: `git clone {url} .selo` (an empty repository clones empty: fine); without: `git init -b {baseBranch} .selo`. Then the folder is checked, `node ${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs folder .selo {folder}`: taken (a branch under `{folder}/`, or a branch holding `{folder}/` at its top) or not a valid name, it says where; the person names another (asked again, the refusal shown, even under ` --questions none`: two projects in one folder mix their files), and the check runs again. A free folder: the project's branch, orphan, holding its folder only (every selo worktree's companion branches from it, `landing.mjs companion`): `git -C .selo checkout --orphan {folder}/{baseBranch}`, then `git -C .selo rm -rqf --ignore-unmatch .` (the clone's checked-out files leave the index and the disk: another project's folder must not stay beside this one). `manifest.mjs` warns until its first commit (step 5). The same project on a second machine needs no setup: clone the companion to `.selo/` and `git -C .selo checkout {folder}/{baseBranch}`.
2. **The exclude lines**, once each, appended to the project's `.git/info/exclude` when missing (never `.gitignore`): `.selo/`, `.claude/worktrees/`, `.claude/local/`, and the root-level selo paths, so a stray copy written at the root is never staged: `/.planning/`, `/selo.yaml`, `/VERSION`, `/selo-run.mjs` (a file of those names the team already tracks stays tracked: an exclude line only hides untracked files; the commit hook refuses it in a project commit anyway). Then `git status --porcelain` must not list `.selo`: it would enter the team's history.
3. **Under `.selo/{folder}/`**, the full setup's files at their place under the home (`rules.md`, **A detached project**, **Paths**):

| File | From | Notes |
|---|---|---|
| `.selo/{folder}/selo.yaml` | `templates/selo.yaml` | as in the full setup. |
| `.selo/{folder}/CLAUDE.md` | `templates/CLAUDE.md`, then `templates/detached.md` | the template's blocks, then the `detached` block right after the `workflow` block: `{{companion_remote}}` the URL (none: `no remote yet`), `{{folder}}` the folder, `{{base_branch}}` the base branch, `{{team_commits}}` the convention agreed (format, examples, body or not). An existing team `CLAUDE.md` is never merged nor moved: it stays the team's. |
| `.selo/{folder}/components/{name}.md` per component | the pack's `templates/{kind}.CLAUDE.md`, else `templates/component/CLAUDE.md` | the component's instructions; its `CLAUDE.md` under its path, if the team has one, is left alone. |
| `.selo/{folder}/rules/planning.md`, `.selo/{folder}/rules/memory.md` | `templates/rules/` | as is. |
| `.selo/{folder}/selo-run.mjs` | `templates/selo-run.mjs` | as is: `node .selo/{folder}/selo-run.mjs` from the root. |
| `.selo/{folder}/.planning/technical-debt.md`, `ideas.md`, `changelog.md` | the templates | as in the full setup; page stubs of a route scan under `.selo/{folder}/.planning/pages/`. |
| `.selo/{folder}/.claude/local/test-logins.example.md` | `templates/test-logins.example.md` | only when a component has `logins`; the logins file itself stays at `.claude/local/`, excluded. |

4. **The person's user settings**, never the project's: the plugin enabled and its permissions in `~/.claude/settings.json` (`templates/settings.json`'s `permissions`, `extraKnownMarketplaces` and `enabledPlugins`, merged as JSON, nothing removed). Show the merge and write it on the person's yes; a refusal leaves the lines in the report for them to add.

## 4. Verify

`node ${CLAUDE_PLUGIN_ROOT}/scripts/manifest.mjs` from the root: `detached: true`, `home` the `.selo/{folder}/` folder, `folder` and `companionBranch` (`{folder}/{baseBranch}`) as chosen, every component's `file` under `.selo/{folder}/components/` and no `missingFile`. `git status --porcelain` in the project shows nothing selo wrote. A component's `build` and `test` run only when the person asks (the code is the team's, already green or not).

## 5. Commit

One commit, in the companion only, on the person's yes, its message in a code block: `git -C .selo add {files}` then `git -C .selo commit --only -m "tools(tooling): selo setup (detached)" -m "{body}" -- {files}`, every file under `{folder}/` (the body lists the files and ends with `Spec: none (tooling)`); the route scan's stubs a second companion commit on the same yes, as in the full setup. Nothing is committed in the project's repository. On a no, or a failure after the Move, the project is put back (`git restore --staged --worktree -- {files moved} {team files edited}`) and the uncommitted `.selo/` removed, so the conversion can run again. Never push either repository: the report reminds the person to push `.selo/`'s branch `{folder}/{baseBranch}` to its remote themselves. Then the full setup's next prompts, the launcher as `node .selo/{folder}/selo-run.mjs`, and one line: a new session loads the plugin's hook, which gives `.selo/{folder}/CLAUDE.md` to every session.

## Converting a selo project

An attached project (`selo.yaml` at the root) becomes a detached one (`project` BR-23): its selo files move to its folder of the shared companion (BR-28), one commit there, then one commit of the project removes them. The history already in the project's repository, pushed or not, is never rewritten: only the commits after the conversion carry nothing of selo.

1. **Refuse**, besides step 1's refusals, naming what blocks: a worktree of the project still open (`git worktree list --porcelain`, every entry but the first, a `prunable` one aside), an entry of the landing queue (« File de merge », `node ${CLAUDE_PLUGIN_ROOT}/scripts/landing.mjs list`, any status), or an uncommitted change to a selo file (`git status --porcelain`): a work in flight would land selo's files back at the root. The person lands or removes them through selo, commits or drops the changes, then runs the conversion again.
2. **Interview**: step 2's three questions only, **The companion**, **The folder** and **Team commits**; the rest is the manifest's (`manifest.mjs`).
3. **The companion**, as step 3.1: a folder taken is refused there, and the person names another.
4. **Move.** The selo files are the files the project's git tracks (`git ls-files`) among: `selo.yaml`, `VERSION`, `selo-run.mjs`, `.planning/**`, the root `CLAUDE.md`, `.claude/rules/*.md`, each component's `CLAUDE.md` under its path, `.claude/local/test-logins.example.md`. Each is copied, as is, to its path under the home (`rules.md`, **A detached project**, **Paths**: `.claude/rules/{f}` as `.selo/{folder}/rules/{f}`, a component's `{path}/CLAUDE.md` as `.selo/{folder}/components/{name}.md`, the rest at the same path under `.selo/{folder}/`), with one change: `.selo/{folder}/CLAUDE.md` gets `templates/detached.md`'s block right after its `workflow` block, filled as step 3.3 says; then `git rm -q {files moved}` in the project (never `--cached`: the root `selo.yaml` must leave the disk, or the project keeps reading as attached), staged, not committed. Then the exclude lines (step 3.2) and the person's user settings (step 3.4). The selo parts of three team files are removed, nothing else of them: the `selo` marketplace, `selo-flow@selo` and the `templates/settings.json` permissions from `.claude/settings.json`; the `contributing` tagged block from `docs/CONTRIBUTING.md`; the `app` and `app:demo` scripts that run `selo-run.mjs` from the root `package.json` (`node .selo/{folder}/selo-run.mjs` replaces them); a file left with nothing of its own is deleted. `.gitignore` is not touched: its lines (`.claude/local/`, a pack's build output) ignore files, they name no selo convention.
5. **Verify**: step 4 (`detached: true`), and `git diff --cached --name-status` in the project lists the files moved as deleted, the team files edited as modified or deleted, nothing else.
6. **Commit**, both on the person's one yes, both messages in code blocks: first the companion, `tools(tooling): selo setup (detached, converted)` as step 5 (the body lists the files moved), so the files are safe before the project drops them; then the project, `git add {team files edited}` and `git commit --only -m "{subject}" [-m "{body}"] -- {files moved} {team files edited}`, one commit in « Team commits » (a removal of the selo tooling), no `Spec:` nor `Code:` line (the commit hook lets a detached project's commit delete selo's root paths, never add one). On a no, or a failure after the Move, the project is put back (`git restore --staged --worktree -- {files moved} {team files edited}`) and the uncommitted `.selo/` removed, so the conversion can run again. Never push either repository: the report tells the person to push both, the project's removal commit with it. Then step 5's next prompts.

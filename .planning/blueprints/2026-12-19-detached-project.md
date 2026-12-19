# A detached project: selo's files in a private companion repository, nothing of selo in the project's history

Pages: none · Domain: `project` · Components: `selo-flow`, `selo-feed` (the plugins, `plugins/`), `api`

For a team repository (Cookies): the person works with selo, the team sees no file, no commit line and no convention of it. An attached project (Tools Factory, selo-ops) is unchanged. Out of scope: turning an attached project into a detached one, a pull request flow (the landing stays local, on the base branch or `SELO_TARGET`), a « Détaché » mark in the web.

## Spec delta
- project + BR-21 — A project is detached when its base checkout holds a `.selo/selo.yaml`: its selo home is that `.selo/` folder, a repository of its own nested in the checkout and left out of the project's versioning (the project's `.git/info/exclude`), each selo worktree holding a worktree of it on the branch of the same name; every selo file another rule names at a checkout's root (`selo.yaml`, `.planning/…`, `VERSION`) is read and written at the same path under that checkout's `.selo/`, and every git read of those files runs in that repository, so that nothing of selo enters the project's history.
- project + BR-22 — In a detached project, the commit that adds or rewrites a changelog entry is the companion repository's; the work it stands for is the project's commit its body names on a `Code: {hash}` line, which the Journal, « Mergé » and a « Récap » card show as the landing commit (BR-11, BR-13, BR-14).

## Business decisions
- Where do selo's files live? → In `.selo/` at the checkout's root, a clone of one private GitHub repository per detached project (a fixed place every script, worktree and Selo Ops finds with no pointer to configure; one repository each, since its branches mirror the project's worktrees).
- What does the team see? → Nothing: no selo file (`selo.yaml`, `CLAUDE.md`, `.planning/`, `.claude/`, `selo-run.mjs`, `docs/CONTRIBUTING.md`, `.gitignore` and `package.json` untouched), no `Spec:` line, no changelog nor `VERSION` change, commit subjects in the team's own convention, asked at setup. Setup never copies a skeleton nor a skin there: application files are the team's.
- Where does the trace go? → Specs, blueprints, changelog and team memory are committed in the companion with selo's conventions (`Spec:` line included), each work's last commit naming the project's commit (`Code: {hash}`).
- Who pushes the companion? → The person, as for the project: no agent pushes either repository.
- How is a project detached? → `/selo-flow:setup detached`, on a repository with no selo file yet; it asks the companion's remote (or creates the folder with `git init`, the person adding the remote).

## Technical defaults
- Home → one resolver in `manifest.mjs` (the root, or `{root}/.selo` when it holds the manifest), used by `spec-check`, `commit-hook`, `landing`, `run`, `ops`, `lane-hint`; `findRoot` stops on either; selo-feed's copies follow.
- Instructions → `.selo/CLAUDE.md` and `.selo/rules/*.md` are given to the session and to each subagent by a hook of the plugin (session start, subagent start); a component's are `.selo/components/{name}.md`, the manifest's `file`, read by the skills (never loaded by path). The team's own `CLAUDE.md` files load as usual and are never written.
- Plugin and permissions → the person's user settings (`~/.claude/settings.json`); nothing in the project's `.claude/settings.json`. Exclude lines written once: `.selo/`, `.claude/worktrees/`, `.claude/local/`.
- Git → `rules.md` gains « A detached project »: a selo file is added, committed, logged and listed with `git -C .selo`, the code in the project's repository; the commit hook asks no `Spec:` line of a project commit and refuses one that stages a path under `.selo/`.
- Worktrees → making a selo worktree adds the companion's worktree at `{worktree}/.selo` on the same branch name; a landing lands the companion's branch with the project's (the project first, then `Code: {hash}`); cleaning removes both; a companion conflict stops the landing as a project conflict does.
- Launcher → `.selo/selo-run.mjs`, run from the root.
- api → one reader of a checkout's selo home, used wherever a selo file is read, written or read through git (planning, manifest and base branch, journal, landings, cleanup, tickets, to-do, ideas).

## Stages
1. selo-flow — `feat(detached-project): selo-flow — selo home in .selo, setup detached, instructions by hook, companion worktrees and landing, no Spec: line in the project`
2. selo-feed — `feat(detached-project): selo-feed — the export and the commit hook read the selo home`
3. api — `feat(detached-project): api — a detached project's selo files read and written under .selo`

## Tests
- selo-flow: manifest resolved from the root, a sub-folder and a worktree of a detached fixture, component files from `.selo/components/`; attached fixture unchanged; `spec-check` and `--merge` on the companion; commit hook (no `Spec:` warning on a project commit, refusal of a staged `.selo/` path, `Spec:` still checked on a companion commit); landing of both branches with `Code:`, companion conflict; run slots from `.selo/selo-run.mjs`; the hook's output for a session and a subagent.
- selo-feed: export of a detached root (selo true, blueprints with draft state from the companion's git, sheets, mockups), plain and attached roots unchanged.
- api: a detached project listed with its specs, blueprints, ideas, to-do, tickets and base branch (read and written under `.selo/`, committed nowhere); Journal and « Récap » giving the project's commit from `Code:`; fragments and cleanup read in the companion; attached project unchanged.

## Progress
- [ ] Stage 1 — selo-flow
- [ ] Stage 2 — selo-feed
- [ ] Stage 3 — api
- [ ] Review
- [ ] Spec merged

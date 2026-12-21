# One shared companion: every detached project's selo files in its own folder of one private repository

Pages: none · Domain: `project` · Components: `selo-flow`, `selo-feed` (the plugins, `plugins/`), `api`

Today each detached project has a private companion of its own, its selo files at its top (`project` BR-21). The person wants one private repository for all their detached projects, one folder each. Builds on `setup detached` and its conversion (BR-23, 98c02079), never a second path beside them.

## Spec delta
- project ~ BR-21 — « A project is detached when its base checkout holds a `.selo/selo.yaml`: its selo home is that `.selo/` folder, a repository of its own nested in the checkout and left out of the project's versioning (the project's `.git/info/exclude`), each selo worktree holding a worktree of it on the branch of the same name; every selo file another rule names at a checkout's root (`selo.yaml`, `.planning/…`, `VERSION`) is read and written at the same path under that checkout's `.selo/`, and every git read of those files runs in that repository, so that nothing of selo enters the project's history. » → « A project is detached when its base checkout holds, in `.selo/`, a clone of its companion repository whose files hold its manifest in one folder, `.selo/{folder}/selo.yaml` (BR-28), or at their top, `.selo/selo.yaml`, for a companion of its own made before: its selo home is that folder, the clone left out of the project's versioning (the project's `.git/info/exclude`), each selo worktree holding a worktree of it on the branch of the same name; every selo file another rule names at a checkout's root (`selo.yaml`, `.planning/…`, `VERSION`) is read and written at the same path under that checkout's selo home, and every git read of those files runs in the companion, so that nothing of selo enters the project's history. »
- project ~ BR-23 — « An attached project becomes a detached one (BR-21) by `/selo-flow:setup detached`: its selo files move to the companion's base branch in one companion commit, and one commit … » → « An attached project becomes a detached one (BR-21) by `/selo-flow:setup detached`: its selo files move to its folder of the shared companion (BR-28) in one companion commit, and one commit … »
- project + BR-28 — `/selo-flow:setup detached`, for a new project as for a converted one (BR-23), asks the URL of the person's shared companion repository, which holds each of their detached projects in a folder of its own, and the project's folder, named by default after the folder of the project's repository; a folder another project already holds in that repository is refused, naming it and where it was found, and the person names another.
- project + BR-29 — A detached project's companion commits touch only its own folder of the shared companion: a companion commit staging a path outside it is refused, naming the path, and no work of one project, its landing and cleanup included, writes, merges or deletes anything of another project's folder or branches.
- project + Non-goal: « Moving a companion of its own, made before BR-28, into the shared one: it keeps working as it is, its files at its top. »

## Business decisions
- Folder name → the project repository folder's name by default (`cookies` for `C:/dev/cookies`), changeable at the question; a name git takes as one branch segment, no `/`, not starting with `.` (it also names the project's branches, below).
- When is a folder taken? → when the shared repository has a branch under `{folder}/`, or the folder at the top of any branch the clone fetched; with no URL (`git init`, remote added later) nothing to compare, no refusal.
- The same project on a second machine → no setup: clone the shared repository to `.selo/` and check out its branch (`{folder}/{base branch}`); setup would refuse the folder as taken (one project per folder, nothing to tell it from another).
- Companions of their own made before (folder-less) → still read and landed as today, no migration, no question; setup only makes shared ones.
- Push → none, of the project nor of the companion; the report reminds the person to push both.

## Technical defaults
- Branches of the shared repository → one orphan branch per project, `{folder}/{baseBranch}`, holding its folder only; a worktree's companion branch keeps the project's worktree branch name, local to that project's clone (each project's clone commits on its own branch, so pushes from two projects never diverge and the person never pulls before pushing; a branch holds no other project's folder, so no work can touch one; the default branch stays the person's, a merge of project branches never conflicts since folders are disjoint).
- Home resolution → `manifest.mjs`: `.selo/selo.yaml` (folder-less) wins, else the one folder of `.selo/` holding `selo.yaml`; two such folders: an error naming them. No pointer file: the project's branch holds one folder (simplest, nothing to keep in sync).
- Manifest → gains `companion` (the clone's top, `.selo/`), `folder` (null folder-less) and `companionBranch` (`{folder}/{baseBranch}`, or `{baseBranch}` folder-less); the missing-branch warning reads it. Scripts tell the clone's top (git, commit paths) from the home (files) everywhere; selo-feed's copies follow.
- Commit hook → a companion commit with a folder refuses (PreToolUse `deny`) a staged path outside `{folder}/` (BR-29); folder-less companions unchanged.
- Landing → `companion`, `add`, `land`, `resync`, `prune` and the cleanup use `companionBranch` as the companion's base; changelog, fragment and `files` read under `{folder}/`.
- Setup → `detached.md` step 3.1 and the conversion's step 3: clone, folder asked and checked, `git checkout --orphan {folder}/{baseBranch}` (index emptied), files under `.selo/{folder}/`; the conversion's « a companion already holding a `selo.yaml` » refusal becomes the taken-folder one.
- Rules and templates → `rules.md` « A detached project », `rules-worktree.md`, `templates/detached.md` and `docs/manifest.md` write the home as `.selo/{folder}/` and companion git as `git -C .selo … -- {paths from .selo/}`.
- api → `projects.home.ts` resolves the home as `manifest.mjs` does and gives the companion's top and base branch; the Journal, cleanup, base branch, landings and export paths (`.selo/{folder}/.planning/…`) go through it; `HOME_NOTE` names the folder. Contract unchanged, no web change.

### Decided during build
- Taken-folder check → `landing.mjs folder {companion path} {name}`, beside `companion` (testable, no new script); valid name and free, else exit 1 naming the branch (a local one before a remote's) or the branch holding the folder.
- Folder name → valid when `git check-ref-format --branch {folder}/main` passes, no `/`, not starting with `.`.
- Setup's taken folder → asked again even under ` --questions none` (two projects in one folder mix their files; no defensible default name).
- Landing entry → unchanged: the companion's base branch comes from the manifest (`changelogOf`), never stored in the entry (Selo Ops reads entries as they are).
- Commit hook with two folders checked out (manifest error) → the project's guard kept, no folder check (the hook never fails a commit on a broken clone).
- Shared companion's top `.selo/` → found as the checkout's companion (`findRoot` from `.selo/` itself), so a `git -C .selo commit` is checked.
- Export with two folders checked out → `detachedHome` returns null and `scanProject` exports the manifest's error (a hook never fails).
- Export's companion commits → read in the clone `.selo/` (where `git -C .selo` runs), not in the project's folder.
- api with two folders checked out → `seloHome` reads the checkout as its home (no file found), never an error: every route keeps answering.
- api's companion reads → git runs in the project's folder, a file shown as `./{file}` (cwd-relative), the log and blame pathspecs as they are; refs and the cleanup's landed check use `{folder}/{baseBranch}` in the clone's top, a fragment folded read under `{folder}/`.
- `HOME_NOTE` → one constant naming both layouts (`.selo/{folder}/`, `.selo/`), not built per project.
- Folder named like a branch of the clone (`main`, `develop`, a remote's included) → taken, the refusal naming that branch (git cannot make `{folder}/{baseBranch}` beside a ref of the same name).
- `setup update` of a folder-less companion → the `detached` block's first sentence written for its own companion (home `.selo/`, branch `{baseBranch}`), the folder clause and the companion commits' folder-only clause dropped.
- Commit hook's `git add` options (`-A`, `-f`) → already left out of the added paths, no change.
- `run.mjs` with two folders checked out → `seloHome`'s own error after `readManifest`'s kept (review finding accepted, no change).

## Stages
1. selo-flow — `feat(shared-companion): selo-flow — home in a project's folder of a shared companion, setup and conversion ask the folder, commits kept to it`
2. selo-feed — `feat(shared-companion): selo-feed — the export and the commit hook read the project's folder`
3. api — `feat(shared-companion): api — a detached project's selo files read from its folder of the shared companion`

## Tests
- selo-flow: manifest from root, sub-folder and worktree of a shared fixture (two folders' branches in the remote, one checked out); folder-less fixture unchanged; two folders checked out → error; `spec-check` on the folder; commit hook refuses a companion path outside the folder; `landing.mjs companion`, `add`, `land`, `resync` on `{folder}/{baseBranch}` with `Code:`; taken-folder detection (remote branch, folder on another branch); `run` from `.selo/{folder}/selo-run.mjs`; instructions hook names the folder.
- selo-feed: export of a shared-companion root (paths `.selo/{folder}/…`, draft state from the companion's git); folder-less and attached unchanged.
- api: a shared-companion project's specs, blueprints, ideas, to-do, base branch, Journal with `Code:`, fragments and cleanup on `{folder}/{baseBranch}`; folder-less detached and attached unchanged.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-feed
- [x] Stage 3 — api
- [x] Review
- [-] Browser test: not run (no browser)
- [x] Spec merged

# Companion in the vault: a detached project's selo home under `{vault}/Artefacts/{folder}`

Pages: none · Domain: `project`, `life`, `settings` · Components: `selo-flow`, `selo-feed` (the plugins, `plugins/`), `api`

Follow-up of #275, #276 and #281: `setup detached` and its conversion write the project's selo files into its folder of the vault set in « Coffre », no longer into a clone in `.selo/`. Kookiz's conversion waits on it.

## Spec delta
- project ~ BR-21 — « A project is detached when its base checkout holds, in `.selo/`, a clone of its companion repository whose files hold its manifest in one folder, `.selo/{folder}/selo.yaml` (BR-28), or at their top, `.selo/selo.yaml`, for a companion of its own made before: its selo home is that folder, the clone left out of the project's versioning (the project's `.git/info/exclude`), each selo worktree holding a worktree of it on the branch of the same name; every selo file … » → « A project is detached when its selo home, the folder holding its manifest, lies in a companion repository kept out of the project's versioning: its folder of the vault, `{vault}/Artefacts/{folder}` (BR-37), which the project's git folder records; or, for a project made detached before, its folder of a shared companion cloned in its checkout's `.selo/` (`.selo/{folder}/selo.yaml`, BR-28), or that clone's top (`.selo/selo.yaml`) for a companion of its own; `.selo/` is left out of the project's versioning (the project's `.git/info/exclude`) and each selo worktree holds in it a worktree of the companion, on a branch of its own; every selo file another rule names at a checkout's root (`selo.yaml`, `.planning/…`, `VERSION`) is read and written at the same path under that checkout's selo home, and every git read of those files runs in the companion, so that nothing of selo enters the project's history. »
- project ~ BR-23 — « …its selo files move to its folder of the shared companion (BR-28) in one companion commit… » → « …its selo files move to its selo home (BR-37, else BR-28) in one companion commit… »
- project ~ BR-28 — « `/selo-flow:setup detached`, for a new project as for a converted one (BR-23), asks the URL of the person's shared companion repository… » → « While Selo Ops has no vault (`settings` BR-37), `/selo-flow:setup detached`, for a new project as for a converted one (BR-23), asks the URL of the person's shared companion repository, which holds each of their detached projects in a folder of its own, and the project's folder, named by default after the folder of the project's repository; a folder another project already holds in that repository is refused, naming it and where it was found, and the person names another. »
- project ~ BR-29 — « A detached project's companion commits touch only its own folder of the shared companion: a companion commit staging a path outside it is refused, naming the path, and no work of one project, its landing and cleanup included, writes, merges or deletes anything of another project's folder or branches. » → « A detached project's companion commits touch only its selo home, its folder of the vault (BR-37) or of the shared companion: a companion commit staging a path outside it is refused, naming the path, and no work of one project, its landing and cleanup included, writes, merges or deletes anything of another project's folder or branches, nor of LifeOS. »
- project + BR-37 — When Selo Ops has a vault (`settings` BR-37), `/selo-flow:setup detached`, for a new project as for a converted one (BR-23), puts the project's selo home in `{vault}/Artefacts/{folder}`, the folder named by default after the project repository's folder, asks no repository URL and records the home in the project's git folder, never in a file of its checkout; a folder already present under `Artefacts` is refused, naming it, and the person names another; the vault's checkout holds the home's files as selo commits them on its current branch, so that they read in Obsidian and the vault's sync pushes them (`life` BR-06).
- project + Non-goal: « Moving a project made detached in `.selo/` (BR-28) into the vault: it keeps working as it is. »
- life ~ BR-06 — « …it stages only markdown files, so that a file dropped in the vault is never pushed unseen;… » → « …it stages only markdown files outside `Artefacts`, which selo alone commits (`project` BR-37), so that a file dropped in the vault is never pushed unseen and a selo work is never committed halfway;… »
- settings - Non-goal: « Writing a detached project's files into its `Artefacts` folder, and the shared companion repository of `project` BR-28 becoming the vault's: this sheet sets the folder's place and naming only. »

## Business decisions
- Vault or `.selo/` clone? → the vault whenever Selo Ops has one; none set (or Selo Ops unreachable) → today's shared-companion setup, unchanged, said in the report.
- Where the base home's files sit? → in the vault's checkout itself, on its current branch (no orphan branch): Obsidian reads them, Selo Ops' sync pushes selo's commits; no agent ever pushes.
- The vault's sync and `Artefacts`? → it no longer stages `Artefacts` (selo commits there, with its `Spec:` and `Code:` lines, never a half-done work), and still pushes those commits.
- Projects already detached in `.selo/`? → read and landed as today, no migration.
- Same project on a second machine? → its vault clone already holds the folder: one command records the home (`landing.mjs home`), no setup.

## Technical defaults
- The vault's path → setup reads `seloOps.vault` from Selo Ops' `GET /v1/settings` (`SELO_OPS_URL`, else `http://127.0.0.1:3900`, as `selo-ops-mcp.mjs`); interactive, it is the recommended answer.
- The record → `{git common dir}/selo/home.json`, `{vault, folder}`, shared by the base checkout and its worktrees, invisible to the team, read by fs; written by `landing.mjs home {vault} {folder}` (a git checkout; the folder a valid branch segment, absent under `Artefacts`; the folder made).
- Resolution → `manifest.mjs`: attached root, then `.selo/` homes as today, then the record: home `{vault}/Artefacts/{folder}` in the base checkout, `{worktree}/.selo/Artefacts/{folder}` in a worktree; `companion` the vault (or `{worktree}/.selo`), `folder` `Artefacts/{folder}`, `companionBranch` the vault's checked-out branch, read from its `HEAD`.
- Worktrees → `landing.mjs companion`: a worktree of the vault at `{worktree}/.selo`, branch `{folder}/{worktree branch}` (one vault for every project: names never collide), from `companionBranch`; `add`, `land`, `resync`, `prune` and the cleanup use that name; `land` refuses (exit 3, nothing landed) a vault off its branch or in a rebase or merge, retried at the next `land`.
- Commit hook → a `git -C {vault}` commit run from the project's session is its companion's: a path outside `Artefacts/{folder}/` refused (BR-29).
- Permissions → setup's user-settings merge adds the home to `permissions.additionalDirectories`, so base-checkout sessions write it without a prompt.
- Setup → `detached.md` step 3.1 and the conversion's step 3: vault → `landing.mjs home`, no clone nor orphan branch; files under the home; companion commits `git -C {vault} … -- Artefacts/{folder}/…`; on a no or a failure, the home folder and the record removed. `rules.md`, `rules-worktree.md`, `templates/detached.md`, `docs/manifest.md` name the companion and the home from the manifest, never `.selo` literally.
- selo-feed → its copies of `manifest.mjs`, `spec-check.mjs` and the commit hook follow; the export reads the home through the record.
- api → `projects.home.ts` reads the record as `manifest.mjs` does (specs, Journal `Code:`, settings overview's tree under `Artefacts/{folder}/`, cleanup removing the vault's worktree and its `{folder}/…` branch); `HOME_NOTE` names the vault layout; LifeOS's sync pathspec excludes `Artefacts/`. Contract unchanged, no web change.

### Decided during build
- Second machine, the folder already in the vault → `landing.mjs home {vault} {folder} --existing` records a folder holding its `selo.yaml`; without the flag a present folder is refused; a project already recording another home is refused, the same record again is said (`exists`) (setup's « absent » check and the second machine's « one command » both hold).
- How scripts tell a vault home → the manifest gains `vault` (its path, null elsewhere), and `companionBranchOf(manifest, branch)` gives a worktree's companion branch (`{folder}/{branch}` in the vault, the same name elsewhere); `add`, `companion` and the cleanup use it.
- `land`'s vault check → on no branch, or with `MERGE_HEAD`, `rebase-merge`, `rebase-apply` or `CHERRY_PICK_HEAD` in its git dir: exit 3, nothing committed on either side, the entry `failed` (with `--yes`) and landed by the next `land`.
- `spec-check --merge` `files` for a home outside the checkout (the vault's, from the base checkout) → absolute, forward slashes; from a worktree still `.selo/Artefacts/{folder}/…`.
- From inside the base vault's folder, no project is found → a folder `{vault}/Artefacts/{folder}` (no `.git` of its own, the vault's top above) is never a checkout root, though it holds `selo.yaml`: every script resolves the home from the project's checkout (the working folder); `spec-check` takes the working folder's home for a sheet under it; the commit hook keeps a commit run in that folder (`-C` it, or a session opened there) to the folder, a `../` path refused (BR-29). Limit: a session opened in the vault itself gets no selo instructions.
- The launcher in a vault home → `node {home}/selo-run.mjs` run from the project's base checkout runs it, once its git folder records that home; from anywhere else it exits 1 naming where to run it; in a worktree's `.selo/Artefacts/{folder}`, the checkout around.
- `templates/detached.md` → placeholders `{{home}}`, `{{companion}}`, `{{folder_path}}`, `{{branch}}` (for the vault and `.selo/` alike) replace `{{folder}}` and `{{base_branch}}`; `setup update` fills them from the manifest.
- Commit hook and the vault → a commit run in the vault is the companion's only when the session's project (its working folder) records that vault; from elsewhere it is none of selo's.
- The export of a vault home from the base checkout → its files' paths absolute (forward slashes), as `spec-check`'s; a blueprint's `next` prompts name it from the home (`.planning/blueprints/{file}`); an edit outside the checkout counts only inside the home (a LifeOS note never does); a `git -C {vault}` commit is the companion's.
- api, a vault home's files from the base checkout → the export's absolute paths read as they are (`seloPath`), and the project file route reads a path inside the checkout or inside its selo home, nothing else outside (a LifeOS note refused).
- api, a vault on no branch → the Journal reads the vault's `HEAD`; the settings overview gives `branch: "HEAD"`, no files, `companion_branch_missing`; the cleanup keeps every worktree (its companion side unlanded).
- api, the settings overview of a vault home → `home` the absolute path, `isShared` true (the vault holds every project's folder); « Ajouter un projet »'s folder check reads a recorded vault home as `detached`.
- A vault folder named like a vault branch (`main`) → `landing.mjs home` refuses it, and a folder with vault branches under `{folder}/`: its worktrees' `{folder}/{branch}` branches could not be made.
- LifeOS's sync and a selo work in `Artefacts` → Selo Ops' commits name its markdown pathspec (`commit -- {pathspec}`), never the whole index; a sync tick with an `Artefacts/` path staged (a landing's squash) waits for the next, so that its rebase's autostash never takes it.
- `land` and LifeOS's rebase → the vault's state is checked again right before the companion's `merge --squash`, in the landings lock; no lock shared with Selo Ops (the sync's skip on a staged `Artefacts/` path covers the squash once staged).

## Stages
1. selo-flow — `feat(companion-vault): selo-flow — a detached project's home in the vault's Artefacts folder, setup and conversion write it there`
2. selo-feed — `feat(companion-vault): selo-feed — the export and the commit hook read a home in the vault`
3. api — `feat(companion-vault): api — a vault home read, cleaned and left out of LifeOS's sync`

## Tests
- selo-flow: `landing.mjs home` (valid, taken folder, bad name, not git); manifest from base, sub-folder and worktree of a vault fixture (`companion`, `folder`, `companionBranch`); `.selo/` shared and folder-less fixtures unchanged; `landing.mjs companion`, `add`, `land` with `Code:`, `resync` on `{folder}/{branch}`, a vault off its branch refused; commit hook refuses a vault path outside the folder and a LifeOS path; `spec-check` reads the vault home; instructions hook gives its `CLAUDE.md`.
- selo-feed: export of a vault-home project (draft state from the vault's git); `.selo/` and attached unchanged.
- api: a vault-home project's specs, blueprints, Journal with `Code:`, settings overview and cleanup (vault worktree and branch removed, another project's kept); the sync commits a LifeOS note and leaves an `Artefacts` change unstaged.

## Progress
- [x] Stage 1 — selo-flow
- [x] Stage 2 — selo-feed
- [x] Stage 3 — api
- [-] Browser test: not run (no browser)
- [x] Review
- [x] Spec merged

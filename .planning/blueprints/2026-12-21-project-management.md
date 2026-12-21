# Project management: add a project, its settings from its card

Pages: `projects` · Domain: `project`, `session`, `settings` · Components: `api`, `web`

## Spec delta
- project + BR-30 — « Ajouter un projet » takes the absolute path of a folder on this machine: « Nouveau projet » a folder absent or empty, which Selo Ops creates and runs `git init` in on the branch `main`; « Dossier existant » a folder that exists, one in no git repository getting the same `git init`, one in a repository taken as it is; a path not absolute, a file, a non-empty folder or one inside a git repository for « Nouveau projet », or a folder whose repository Selo Ops already lists as a project (BR-01) is refused with its reason, nothing written.
- project + BR-31 — A project added is attached or detached (BR-21): a folder with no selo manifest gets a setup session (`session` BR-24) running `/selo-flow:setup`, or `/selo-flow:setup detached` when « Détaché » is chosen; an attached selo project chosen « Détaché » gets one running `/selo-flow:setup detached`, which converts it (BR-23); a selo project already in the mode chosen gets no session, Selo Ops asking the installed selo-feed plugin to rescan it so that it lists at once; a detached project is never turned back to attached; a project new to selo lists once its setup wrote its manifest (BR-04).
- session ~ BR-24 — « …a recette (`qa` BR-01) or a question sheet's discussion (`question-sheet` BR-10), or a worktree's landing…and only in a project's checkout or one of its worktrees (`project` BR-01): … » → « …a recette (`qa` BR-01) or a question sheet's discussion (`question-sheet` BR-10), a project's setup (`project` BR-31), or a worktree's landing…and only in a project's checkout or one of its worktrees (`project` BR-01), or the folder a project's setup adds (`project` BR-31): … »
- session ~ BR-01 — « …and marks ended the session files left live for good (BR-66), and its own data… » → « …and marks ended the session files left live for good (BR-66), and creates a project's folder and its git repository (`project` BR-30), and its own data… »
- session ~ BR-01 — « …and the cleanup's own pass (`project` BR-18) apart from it, at most every 10 minutes per project. » → « …and the cleanup's own pass (`project` BR-18) apart from it, at most every 10 minutes per project; adding a project (`project` BR-30) runs it in the folder added, on the person's request. »
- settings ~ BR-01 — « …a landing entry's removal and a file validated with the person's edits (`session` BR-98) aside (`session` BR-01)… » → « …a landing entry's removal, a file validated with the person's edits (`session` BR-98) and a project added (`project` BR-30) aside (`session` BR-01)… »
- projects + FR-28 — « Ajouter un projet », in the header and in the empty page (FR-15), opens a window: « Nouveau projet » (« Selo Ops crée le dossier et initialise son dépôt git. ») or « Dossier existant », then « Dossier », an absolute path; for « Dossier existant », once the path is read, what the folder is (« Pas un dépôt git : il sera initialisé », « Dépôt git · pas encore selo », « Projet selo · attaché », « Projet selo · détaché ») and « Mode », « Attaché » (« Les fichiers selo sont versionnés avec le code. ») or « Détaché » (« Les fichiers selo vivent dans un dépôt compagnon privé : rien de selo dans l'historique de l'équipe. »), « Attaché » by default, « Détaché » alone for a detached project (`project` BR-30, BR-31); a new project is attached.
- projects + FR-29 — « Ajouter » stays disabled while « Dossier » is empty, and while a setup session is needed and « Lancer les sessions en CLI » is off or unread, with `sessions-live` FR-60's reasons; a setup launched closes the window with the toast « Setup selo lancé dans {dossier} » and « Voir la session », which opens it in Sessions live, where its questions are answered; a project rescanned closes it with « Projet ajouté », its card showing; a refusal or a failure keeps the window and its text, its reason under the field.
- projects + FR-30 — Each project's card (FR-02) has a gear button, « Réglages du projet » on hover and for assistive tech, that opens the project's view scrolled to « Réglages selo » (FR-26), its first choice focused, without the card's own click (FR-04); the address keeps it.
- projects - Non-goal: « Editing a file or running a selo command: the page reads, copies prompts, asks questions (`researcher` BR-03), settles their proposals (`researcher` BR-04) and writes the project's own selo settings (FR-26) only. »
- projects + Non-goal: « Editing a project's files: the page reads, copies prompts, asks questions (`researcher` BR-03), settles their proposals (`researcher` BR-04), writes the project's own selo settings (FR-26) and adds a project (FR-28), whose setup a selo session does. »

## Business decisions
- Where to add a project? → « Ajouter un projet » in the Projects header and empty page, one window, two choices (one entry, the request's « clear action »)
- New project's mode? → attached, no choice (a repository created here has no team history to keep selo out of; `/selo-flow:setup detached` converts later)
- Who writes selo's files? → a setup session in the folder, never Selo Ops (setup's interview needs the person; detached conversion is #275's, the companion's layout whatever #276 makes it)
- Existing folder outside git? → initialised like a new one, said before « Ajouter » (detached and setup both need a repository)
- Settings from the card? → a gear opening the project's view at « Réglages selo » (FR-26), not a second settings window (one place for the project's settings)

## Technical defaults
- Folder check and add → two api routes under the projects feature, a read that classifies the folder, a write that creates, inits, then launches or rescans (one place for BR-30's guards)
- Setup launch → the launches service's CLI launch, its folder guard widened to the folder being added only, « Modèle des sessions », « Mode auto » as FR-61 last remembered, named « {dossier} · setup selo »
- Rescan → `node {selo-feed installPath}/scripts/ops.mjs scan {folder}`, installPath from Claude Code's `installed_plugins.json`; no selo-feed installed: refused with its reason
- `git init -b main` through the api's existing git runner, no new dependency; no native folder picker (a typed path, the same in browser and desktop app)
- Settings link → the projects address' existing project param plus a `section=settings` param, scrolled on render

### Decided during build
- « Nouveau projet » on an empty or absent folder inside a git repository? → refused `folder_not_new`, BR-30's delta line says so (a `git init` there would nest a repository in another); an absent folder is read through its nearest existing parent, so one inside a listed repository is `already_listed`
- The two routes? → `GET /v1/projects/folder?path=` (kind `missing`, `empty`, `plain`, `git`, `attached`, `detached`) and `POST /v1/projects` (`outcome` `setup` with the session, or `rescanned` with the project id); BR-30's refusals 422 (`path_not_absolute`, `not_a_folder`, `folder_missing`, `folder_not_new`, `detached_to_attached`, `selo_feed_missing`), 409 `already_listed`, 409 `add_in_progress` for a second add of a folder while the first runs (one place for the codes the window shows)
- Quota on a setup launch? → guarded as every start (`session` BR-68), `isQuotaOverride` taken, checked with the CLI switch before any write (no folder left behind by a refused launch)
- A rescan with the CLI mode off? → allowed, no session needed (FR-29 disables only when a session is needed)
- The setup session's records? → its CLI link and launch record as any launch; no parent, ticket nor spec-sheet hold (no project yet)
- The demo's rescan? → a scanner that does nothing (the demo's plugins are no install)
- When is « Dossier existant » read? → 400 ms after typing stops, a read of another path never shown; its refusal under the field; « Ajouter » not held by the read (the add's own guards answer)
- An existing folder not read yet, for FR-29's CLI block? → counted as needing a session (« Ajouter » never promises a launch it cannot make)
- « Voir la session »? → shown when the launch returns a Claude Code session id, opening it at `/?session={id}`; none otherwise (no id to open)
- « {dossier} » of the toast? → the folder's last segment, as the session's own name
- Where « Ajouter un projet » sits in the header? → on every view of the page, the cards' and a project's, beside « Mis à jour »
- The gear on a card? → a sibling of the card's button over its corner (never a button in a button); `section=settings` cleared by « Tous les projets » and a card's own click
- A setup that does not start after the folder was written? → the add undoes what it wrote (the folders it created, else the `.git` it initialised), so the same add can be retried
- The add's buttons while it runs? → the window's fields frozen, so its outcome and its toast are never reset mid-way
- The toast with « Voir la session »? → 14 s, the warnings' duration (3.5 s is gone before the button can be used)

## Stages
1. api — `feat(project-management): api — add a project: folder check, git init, setup launch or rescan`
2. web — `feat(project-management): web — « Ajouter un projet » window and the card's settings gear`

## Tests
- api: path relative, a file, non-empty for new, already listed → refused, nothing written; new absent and empty → created, `git init` on `main`; existing outside git → init; each of the four folder kinds × mode → setup, setup detached, conversion, rescan, detached→attached refused; CLI off with a session needed → refused; launch guard still refuses any other outside folder; selo-feed absent → refused
- web: window states per folder kind, « Détaché » alone for a detached one, disabled reasons, toasts, refusal kept under the field; gear opens the view at « Réglages selo » without the card's click; empty page button
- browser: add an existing selo folder (rescan) and a new folder (setup launched) at 1280 px, the window and the gear at 390 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

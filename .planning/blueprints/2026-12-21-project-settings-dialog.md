# Project settings dialog: every setting of a project in one window

Pages: `projects` · Domain: `project` · Components: `api`, `web`

## Spec delta
- projects ~ FR-30 — « …that opens the project's view scrolled to « Réglages selo » (FR-26), its first choice focused, without the card's own click (FR-04); the address keeps it. » → « …that opens « Réglages du projet » (FR-31) over the cards, without the card's own click (FR-04); the address keeps it. »
- projects ~ FR-26 — « Under the project's facts (FR-05), « Réglages selo · {project} » offers » → « Under the project's facts (FR-05) and in « Réglages du projet » (FR-31), « Réglages selo · {project} » offers »
- projects + FR-31 — « Réglages du projet · {project} », opened by a card's gear (FR-30) or the same gear beside the name of the project's view (FR-05), is a window showing, in this order, « Configuration » (FR-32), « Mode » (FR-33), « Réglages selo » (FR-26) and, for a detached project, « Fichiers du compagnon » (FR-34), read each time it opens; only « Réglages selo » writes; Échap, its close button or a click outside closes it, the page as it was; the address keeps it.
- projects + FR-32 — « Configuration » shows the project's manifest (`project` BR-32): its base branch, the selo version that last set it up, its languages (« Conversation », « Dépôt »), its changelog mode (« Fichier », « Fragments », « Fragments conservés »), « Ports fixes » when set, then one row per component in stage order with its path, kind, stack, skin when it has one and the components it needs, then its services with their port, then its warnings; a manifest that cannot be read says so with its error, the other sections staying.
- projects + FR-33 — « Mode » shows « Attaché » (« Les fichiers selo sont versionnés avec le code. ») or « Détaché » (« Les fichiers selo vivent dans un dépôt compagnon privé : rien de selo dans l'historique de l'équipe. »), and for a detached project (`project` BR-21) its selo home (`.selo/{folder}`, or `.selo` for a companion of its own), « Compagnon partagé » or « Compagnon à lui » (`project` BR-28), its companion branch and the companion's remote address, without the user or token it may hold, when it has one.
- projects + FR-34 — « Fichiers du compagnon » lists the files the companion commits for the project (`project` BR-32) grouped by folder, paths from its selo home, with their count; none says « Aucun fichier dans le compagnon », and a companion that cannot be read says so with its error, the other sections staying.
- project + BR-32 — A project's settings are read from its base checkout each time they are asked: its manifest as selo resolves it, from its selo home (BR-21), and for a detached project the files its companion holds in that home on its companion branch only, never another project's folder nor the companion's top (BR-29).
- projects + Non-goal: « Changing a project's manifest, mode or companion from « Réglages du projet »: `/selo-flow:setup` does it. »

## Business decisions
- What the gear opens → the window over the cards, no longer the project's view (the request: a small window on settings alone)
- « Réglages selo » in the project's view → kept, the window reuses the same block (no lost access, no second copy of FR-26's behaviour)
- The window from the project's view too → the same gear beside its name (one entry to the settings wherever the person is)
- Companion files shown → those committed in the project's own folder, read-only, no click-through (what the companion holds, never a neighbour's files)
- Mode change from the window → none, the window reads (conversion stays `/selo-flow:setup detached`, `project` BR-23)

## Technical defaults
- One read route `GET /v1/projects/:id/settings-overview` (manifest, mode, companion files; each part with its own error), the export unchanged
- Manifest read by the installed selo-feed's `manifest.mjs` run in the base checkout (its resolved JSON, as the rescan of `project` BR-31 finds the plugin); no selo-feed: « Configuration » says so; no YAML parser added
- Companion files by `git ls-tree -r --name-only {companionBranch} -- {folder}/` in the base checkout's `.selo/` (the top's files for a companion of its own, `.selo` subfolders aside); remote by `git remote get-url origin`, absent left out
- Address: a `settings={projectId}` param, cleared on close; `section=settings` (FR-30 before) read once as it, so old links still open the window
- `ProjectCards.tsx` untouched: its `onOpenSettings` is rewired in the page (#277 conflicts kept away); the window on the shared `Modal`, full screen on a phone
- The demo serves a fixed overview for a detached and an attached project (the demo's plugins are no install)

### Decided during build
- Response shape → `{ manifest, manifestError, companion: { home, isShared, branch, remote, files, filesError } | null }`, each error `{ code, message }`: `selo_feed_missing`, `manifest_unreadable`, `companion_branch_missing`, `companion_unreadable` (the web tells « selo-feed absent » from a manifest error by its code)
- « `.selo` subfolders aside » for a companion of its own → a top-level folder holding its own `selo.yaml` (another project's) is left out, every other file of the branch listed (BR-29's spirit, no hard-coded name)
- Manifest read → `node {selo-feed}/scripts/manifest.mjs {root}` as a child process (15 s timeout, its stderr as the error), components sorted by its `stages`; a field an older plugin lacks reads as its default
- Remote → git failing on `remote get-url` reads as no remote, never an error of the part
- Demo → harbor-mobile detached in a shared companion, every other id attached; the demo's fake answers any id (no 404 there)
- Route tests → this repository's own `plugins/selo-feed` registered as the installed selo-feed, real git repositories
- Toast in the window → « Réglage enregistré » rendered inside « Réglages du projet » while it is open (the modal's top layer hides the page's own toast)
- Old `section=settings` address → rewritten once to `settings={project}`, the project's view kept under the window
- Focus of FR-30 before → dropped: the view's « Réglages selo » no longer scrolls nor focuses, the window opens on its title
- « Ports fixes » and « Compagnon partagé » / « Compagnon à lui » → tags; « Attaché » / « Détaché » and their lines reuse « Ajouter un projet »'s words
- Manifest warnings → neutral text (`design.md`: amber only for what waits on the person)
- Review: a companion part's git failure → always `companion_unreadable` (never `git_failed`); a `.selo/` without its own `.git` → `companion_unreadable`, git never walking up to the project's repository
- Review: the remote → its userinfo (`user:token@`) stripped before it is served
- Review: Échap → held only while the window shows (its project found), a `settings` id naming no project leaves it to the panel and the full screen
- Review: « Réglages selo »'s title → an `h3`, in the view and the window, its look unchanged

## Stages
1. api — `feat(project-settings-dialog): api — a project's settings overview: manifest, mode, companion files`
2. web — `feat(project-settings-dialog): web — « Réglages du projet » window from the card's and the view's gear`

## Tests
- api: attached project → manifest parts, mode attached, no files; detached shared → home, branch, remote, its folder's files only (a neighbour's folder in the companion left out); companion of its own → `.selo` top files; manifest error and selo-feed absent → that part's error, others served; unknown project → 404
- web: a pure `.ts` grouping of companion files by folder and the changelog-mode labels; no component test (`web/CLAUDE.md`)
- browser: card gear opens the window over the cards (attached and detached), a choice of « Réglages selo » saves with its toast, Échap and the address reopen it, the view's gear; 1280 px and 390 px (full screen)

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

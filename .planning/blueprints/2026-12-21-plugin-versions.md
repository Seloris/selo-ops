# Selo plugins' versions: which sessions and projects lag behind the version being developed

Pages: `projects`, `sessions-live` · Domain: `app`, `project`, `session` · Components: `selo-feed` (the plugin, `plugins/`), `api`, `web`

Request #284. Today Selo Ops shows the installed plugins' versions (`sessions-live` FR-02) and warns when a session's selo-feed differs from the installed one (FR-39); it never compares with the version being developed in selo-ops, nor gives a project's selo version a state.

## Spec delta
- project + BR-38 — The developed version of each plugin of the « selo » marketplace is the one its `plugin.json` gives in the main checkout of the project whose main checkout holds that marketplace, the plugins being those the marketplace lists; with no such project, the developed versions are unknown and every place that compares them says so.
- project + BR-39 — A plugin version compared with the developed one (BR-38) is « À jour » when equal, « En retard » when lower in any of its three numbers (a patch included), « Plus récente » when higher, and « Inconnue » when either is unknown or not three numbers.
- project + BR-40 — A project's selo version is the `selo:` field of the manifest in its main checkout (BR-21), never a worktree's, compared with the developed selo-flow (BR-39), « Inconnue » with no field; a project « En retard » is brought up to date by `/selo-flow:setup update`, which Selo Ops offers to copy and never launches.
- session + BR-101 — A session uses the selo plugins' versions its selo-feed records at the session's start, kept until the session is resumed (a resume records them again), so that a session opened before an update still reads the version it loaded; a session whose export records none (opened before selo-feed recorded them) has them « Inconnue ».
- app ~ FR-08 — « … the nine sections in this order, each saying under its title when it applies: … « Sons » (FR-32) and « Liste des sessions » (FR-34), « Tout de suite »; … » → « … the sections in this order, each but « Plugins selo » saying under its title when it applies: … « Sons » (FR-32) and « Liste des sessions » (FR-34), « Tout de suite »; « Plugins selo » (FR-44), read-only, with no such line; … »
- app + FR-44 — « Plugins selo » of « Réglages », read-only, says where the developed version comes from (the folder and its branch) and that a session keeps the version it loaded, then one row per plugin of the marketplace (`project` BR-38): its developed version, its installed one with its state (`project` BR-39), its open sessions not archived « En retard » and those « Inconnue » (`session` BR-101), « À jour » when neither, and for selo-flow its projects « En retard » out of all (`project` BR-40), « — » for the others; below 640 px, one card per plugin.
- app + FR-45 — A count of FR-44 opens, folded by default, its list: a project with its version, the developed one and « En retard », and `/selo-flow:setup update` with « Copier »; a session with its state, title, project and branch, and its version; with no developed version, FR-44 says « Version développée inconnue : selo-ops n'est pas dans tes projets », the installed versions kept.
- projects + FR-40 — Each project's card (FR-02) ends with a « selo » line: its selo version (`project` BR-40) with its state (`project` BR-39), « 3.10.0 → 3.23.0 » and an amber « En retard » when behind, a green « À jour », a blue « Plus récente », or « Inconnue » with « pas de version dans selo.yaml ».
- projects ~ FR-05 — « … branch and base branch, the selo version of its export, its uncommitted files … » → « … branch and base branch, « selo-flow (setup) », its selo version (`project` BR-40), and « selo-feed (export) », the selo-feed version that wrote its export, each with its state (`project` BR-39), its uncommitted files … »
- projects ~ FR-32 — « … the selo version that last set it up, its languages … » → « … the selo version that last set it up with its state and the developed version (`project` BR-39), and when « En retard » the command `/selo-flow:setup update` with « Copier » (`project` BR-40), its languages … »
- projects + Non-goal: « Launching `/selo-flow:setup update` from Selo Ops: the command is copied. »
- sessions-live ~ FR-39 — « A session written by a selo-feed version that is not one the header lists shows a small amber warning, « Écrite par selo-feed 2.1.0, autre version que celle installée », beside its age in the list, beside its state in the cards, and beside « Écrit par » in the detail; nothing shows when the export gives no version or Claude Code lists no selo-feed. » → « A session not archived using a selo plugin « En retard » (`session` BR-101, `project` BR-39) shows after its title, in the list and the cards, a small amber badge naming the first such plugin of the marketplace and its version (« selo-feed 3.11.1 »), each plugin behind with its developed version and « Relance la session pour charger la nouvelle version. » on hover; an open selo session whose versions are all « Inconnue » shows a grey « version inconnue » instead; nothing shows otherwise, nor while the developed versions are unknown. »
- sessions-live ~ FR-182 — « … in the context menu (FR-165) of a session FR-39 marks that is not archived … » → « … in the context menu (FR-165) of a session FR-39 marks « En retard » that is not archived … »
- sessions-live + FR-233 — The « Détails » tab shows, in place of « Écrit par », one line for « selo-flow » and one for « selo-feed »: the version the session uses (`session` BR-101) and its state (`project` BR-39), « 3.21.1 → 3.23.0 » with « En retard » when behind.

## Mockup
[Réglages « Plugins selo », project cards, project view and settings, sessions live and detail, phone; the header-pill variant rejected](../mockups/2026-12-21-plugin-versions.html)

## Business decisions
- A session's versions → selo-feed records them (a `plugins` field) at SessionStart, from `installed_plugins.json` or the loaded plugin root; older sessions read « Inconnue » (selo-feed only knew its own `writtenBy`).
- Reference and « En retard » → selo-ops main checkout's `plugins/*/.claude-plugin/plugin.json` of the « selo » marketplace; any lower version lags, patches included; a higher one reads « Plus récente »; selo-ops absent from the projects → developed version unknown, said.
- A project's version → the `selo:` field of its main checkout's `selo.yaml` only, exported with the project; a project scope install is not shown.
- Summary counts → open sessions only (a closed one cannot be restarted).
- A lagging project → `/selo-flow:setup update` with a copy button only, no launch; the header-pill variant of the mockup is not built.

## Technical defaults
- selo-feed SessionStart → `plugins: { "{name}": "{version}" }` for each `{name}@selo` of `installed_plugins.json`, the session's project scope entry before the user one, its own from its `plugin.json`; written at a start or a resume, kept by a compaction or a clear (revised during build, below); the project export's `manifest` gains `selo` (null when absent); additive, no schema bump.
- selo-feed release → a `minor` fragment `plugins/selo-feed/changelog.d/plugin-versions.md`, folded and bumped by `plugin-version.mjs` at the landing; selo-flow untouched.
- Reference project → the one whose main checkout holds `.claude-plugin/marketplace.json` named `selo` (no name hard-coded), read on demand, cached by file mtime.
- api → one read-only `GET /v1/plugin-versions` (reference folder and branch, per plugin developed, installed, open sessions and projects lagging or unknown) for « Réglages »; sessions carry `plugins`, projects `seloVersion`; the web compares with one helper (`project` BR-39).
- FR-39 → the badge vs the developed version replaces the warning vs the installed one (one amber mark per session, never two); FR-182 follows it; the detail's « Écrit par » gives way to the two plugin lines.
- Demo → seeds a selo-ops project holding the marketplace, sessions behind, up to date and unknown, projects in each state.

### Decided during build
- selo-feed install picked for a session → the entry whose `projectPath` is the session's checkout or its main checkout, else the `user` one, never another project's install nor a first-entry fallback (a project scope install elsewhere is not what this session loads).
- selo-feed `plugins` rewritten at a `SessionStart` of source `resume` (and `startup`), kept on `compact` or `clear` → a resumed session (`claude --resume`, Selo Ops' resume launch) loads the plugins installed now, so a record kept from its first start would read « En retard » for ever; revises the Technical default « written once, never rewritten » and `session` BR-101's wording (review).
- selo-feed `plugins` on a session never started by a `SessionStart` the hook saw → left absent, read « Inconnue » (`session` BR-101), never filled by a later event (a later read could give a version the session did not load).
- api project fields → `seloVersion` is now the manifest's `selo:` of the base checkout (`project` BR-40), the export's selo-feed version moves to `feedVersion` (projects FR-05's « selo-feed (export) »); the web reads both at stage 3.
- api reference → the first project by name whose base checkout's `.claude-plugin/marketplace.json` is named `selo`; a plugin's developed version from `{source}/.claude-plugin/plugin.json` of a string `source`, else null (a remote source gives none).
- api sessions counted (app FR-44) → open, not archived, neither outside selo nor a launch the export has not seen (`session` BR-35): neither loaded anything selo-feed recorded.
- api developed version unknown (no reference, or a plugin.json without version) → that plugin lists no session nor project (every state would read « Inconnue »); with no reference, the rows are the selo plugins Claude Code lists as installed.
- api a lagging session's project → the sessions list's project (`projectId`, `projectName`), as Sessions live names it.
- Demo → selo-ops' marketplace at selo-flow 3.23.0 and selo-feed 3.13.0, the installed selo-feed and every session's writer moved to 3.13.0 so that no session reads as written by another version.
- web FR-39's marks → the amber badge on any session not archived (closed included, as FR-182's « Recréer »), the grey « version inconnue » on open ones only (every closed session from before selo-feed recorded its versions would carry it), none while no developed version is known; refines the FR-39 line of the delta.
- web helpers → BR-39's compare in `shared/lib/versions.ts` and its line « 3.10.0 → 3.23.0 » with its pill in `shared/ui/VersionCompare` (three features use them); `usePluginVersionsQuery` in `settings/data`, read every minute, imported by the projects and Sessions live (`across-features.md`); the state colours added to `design.md`.
- web FR-44 below 640 px → the same table, each row a card by CSS, each value under its label; the sessions' counts carry no « sur N » (the endpoint gives no total of open sessions), the projects' do.
- web FR-233 → one « Détails » line per plugin the endpoint lists, in its order, none while it is unread; FR-32's « Copier » uses the page's copy toast.
- app FR-08's « when » line → none for « Plugins selo »: it sets nothing, so it applies neither now nor at the next session; the FR-08 line of the delta says so (review).
- web FR-39's badge → after the title, outside its ellipsis: on a list row the title (with its step chip) is cut, the badge never, at any width, as the mockup's 360 px row (browser test).
- web FR-39's hover → per plugin behind « {name} {version} · en retard » then « Développée : {developed}. », then « Relance la session pour charger la nouvelle version. », the mockup's wording (browser test).
- web FR-45's session row → its state as Sessions live names it (`sessions.state.*`, the endpoint giving `sessionState`), title, project · branch, version, then « En retard » or « Inconnue » last, as the mockup (browser test).
- web « Copier » → `SETUP_UPDATE` once in `shared/lib/versions.ts`; Réglages' button says « Copiée » itself (no page toast there), the project's settings use the projects page's copy toast: each follows its page (review).
- web FR-39's badge under 480 px → the age's cell (its sheet chips and age) held to 40 % of the list, cut on its start, so that a row's title keeps room for its badge (browser test, round 2).
- Demo → every export written by the developed selo-feed (3.13.0), harbor-mobile's by 3.12.0, so that projects FR-05's « selo-feed (export) » shows each state (browser test, round 2).
- projects FR-32 at the sync → `main`'s « Réglages du projet » redesign (project-settings-redesign) rewrote FR-32 and moved the window to `ProjectSettingsWindow`: the delta's « before » follows its new text, the version's state and « Copier » put in its « Configuration selo », « Copier » saying its result in the window's own toast (both behaviours kept).
- Demo → each project's settings give the selo version its export gives (`DEMO_SELO_OF`), so a project's card, view and settings agree (browser test).

## Stages
1. selo-feed — `feat(plugin-versions): selo-feed — a session's plugin versions and a project's selo version in the export`
2. api — `feat(plugin-versions): api — developed, installed and recorded plugin versions, lagging sessions and projects`
3. web — `feat(plugin-versions): web — plugin versions in Réglages, project cards and view, sessions live`

## Tests
- selo-feed: SessionStart writes `plugins` (project scope before user, own version, no installed file); later events keep it; `manifest.selo` exported, null when absent.
- api: reference found, none, a marketplace of another name; states equal, lower patch, higher, unknown, malformed; open sessions only (closed, archived out); no `plugins` counted unknown; project version from the main checkout, not a worktree.
- web: compare helper; « Plugins selo » rows, folded lists, unknown developed, « Copier »; card line in four states; view facts; settings line and command only when behind; badge only behind, unknown chip, tooltip; detail lines.
- browser: Réglages « Plugins selo » at 1280 and 360 px; project cards, view and settings dialog; sessions live badge, tooltip and detail; compared with the mockup.

## Progress
- [x] Stage 1 — selo-feed
- [x] Stage 2 — api
- [x] Stage 3 — web
- [x] Review
- [x] Browser test — two rounds; round 2's gaps (badge at 360 px, demo's selo-feed of the exports) fixed after it, not seen again; pre-existing, not this work: header « Nouvelle session » overflow at 1280 px, nav tabs overflow at 360 px
- [x] Spec merged

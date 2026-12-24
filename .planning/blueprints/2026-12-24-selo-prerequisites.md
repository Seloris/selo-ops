# Selo prerequisites: checked, and fixed, in « Ajouter un projet »

Pages: `projects` · Domain: `project` · Components: `api`, `web`

Lands after `folder-trust` (8764fd1f, waiting to be merged), which changes the same window, routes and sheets: the prerequisites come before the add, its « Faire confiance à ce dossier ? » after it, untouched here. The « before » texts below hold with and without it; its ids (`project` BR-65, BR-66) are left free.

## Verified first (2026-12-24, Claude Code 2.1.358, a throwaway `CLAUDE_CONFIG_DIR` and a made-up « selo » marketplace)
- `plugin marketplace add` of the source already known → exit 0, nothing changed; of another source → exit 0 too, the known one silently replaced for every plugin installed from it; of a missing folder → exit 1.
- `plugin install {plugin}@selo --scope user` → recorded in `plugins/installed_plugins.json` and `enabledPlugins` of `settings.json`; on a disabled plugin → enabled again; without the marketplace → exit 1.

## Spec delta
- projects ~ FR-29 — « « Ajouter » stays disabled while « Dossier » is empty, and while a setup session is needed and « Lancer les sessions en CLI » is off or unread, with `sessions-live` FR-60's reasons; … » → « « Ajouter » stays disabled, its reason on hover, while « Dossier » is empty, and while a prerequisite of this add (`project` BR-67) is missing (« Prérequis manquant : {prérequis} », the first of FR-42's lines), being read (« Vérification des prérequis… ») or could not be read (« Les prérequis n'ont pas pu être lus », with « Vérifier à nouveau » in the window); … »
- projects + FR-42 — « Ajouter un projet » (FR-28) shows « Prérequis manquants » above its form only while this add lacks one (`project` BR-67), one line each, in this order: « Claude Code introuvable » (« Installe-le, puis redémarre Selo Ops. », with a link to its installation page); « « Lancer les sessions en CLI » est désactivé » with « Activer », which turns it on (`settings` BR-05), a failure said on the line; « Plugin selo-flow non installé », then « Plugin selo-feed non installé » (« désactivé » for one installed from « selo » but off), with « Installer » (FR-43), inactive with its reason while Claude Code is not found; « Git n'a ni nom ni email pour signer le premier commit », or the one it lacks, with the `git config --global` command of each to copy, or « Git introuvable » (« Installe-le, puis redémarre Selo Ops. »); « Vérifier à nouveau » and the window regaining the focus read them again, and a line goes once its prerequisite is there.
- projects + FR-43 — « Installer » (FR-42) opens under its line the source of the plugin (`project` BR-68) and the commands about to run, with « Lancer l'installation », which alone runs them, and « Annuler », which runs nothing; « Installation… » shows meanwhile, the other plugin's « Installer » waiting, and closing the window does not stop it; a failure says « L'installation a échoué : {raison} » in French, Claude Code's own message under it, with « Réessayer ».
- project ~ BR-31 — « …a project new to selo lists once its setup wrote its manifest (BR-04). » → « …a project new to selo lists once its setup wrote its manifest (BR-04); an add lacking one of its prerequisites (BR-67) is refused, nothing written. »
- project + BR-67 — An add that starts a setup session (BR-31) needs Claude Code found, « Lancer les sessions en CLI » on (`settings` BR-05), selo-flow and selo-feed each installed and enabled for the person (their user scope, never a project's alone), and a git name and email for the first commit, as git resolves them for that folder; an add that only rescans a selo project needs selo-feed alone.
- project + BR-68 — Selo Ops installs a selo plugin only on the person's click on « Lancer l'installation » (`projects` FR-43), for the person's user scope, one at a time, from the « selo » marketplace Claude Code already knows, never replacing its source, else from the main checkout Selo Ops runs from, added first; what is installed and enabled afterwards says whether it worked; no launch, no start of Selo Ops' own and no tool given to an agent (`session` BR-76) ever installs a plugin or turns « Lancer les sessions en CLI » on.

## Business decisions
- Which source is shown and used? → the « selo » marketplace Claude Code already knows, else the folder of Selo Ops' own main checkout (adding another one would silently move every selo plugin to it, and `project` BR-43 updates them from that checkout)
- Which prerequisites block an add? → all of them for a setup session, selo-feed alone for a selo project only rescanned (as today, where the CLI mode off never blocks a rescan); only those are shown
- How many clicks to install? → two: « Installer » shows the source and the commands, « Lancer l'installation » runs them (the source is always seen before the click that installs)
- A plugin installed but disabled → same line and same action, « désactivé » in its text (the installation enables it again)
- Is Claude Code's sign-in checked? → no, only the prerequisites asked (a setup in a Claude Code never signed in still stops in its session)

## Technical defaults
- Where does it live? → a `prerequisites` feature of its own in the api, a component of its own in the window; the shared files (`app.ts`, `demo.ts`, `test/setup.ts`, `projects.add.ts`, `ProjectsPage.tsx`, `AddProjectDialog.tsx`, `addProject.ts`) get a few lines each, so that the merge with folder-trust keeps both sides
- Routes → `GET /v1/prerequisites` (`path` optional, an existing folder's), `POST /v1/prerequisites/plugins/{name}/install`, the name one of the two plugins, no source nor scope taken from the caller; the CLI mode stays read and saved by the settings' routes
- Who may install? → a request with an allowed browser `Origin`, folder-trust's `requireOrigin`; not on `main` yet at the build: the same function copied word for word from its branch, so that git merges it as one (limit: a session with a shell runs as the person and could run the commands itself)
- Refusals → the add `409 prerequisites_missing`, before any write; the installation `409 install_running`, `502 claude_not_found`, `marketplace_add_failed`, `plugin_install_failed`, `504 install_timeout`, Claude Code's message in the detail
- Claude Code found → `CLAUDE_BIN --version` through `runClaude`, as a launch starts it; only a program that cannot be started counts as not found
- Plugins → the user-scope entry of `installed_plugins.json` and the same key `true` in `enabledPlugins` of the user's `settings.json`, whatever the marketplace's name (a fork counts, as `session` BR-01); a file missing or unreadable reads as not installed
- Known source → `known_marketplaces.json`; known, `marketplace add` is not run; one whose folder is gone counts as unknown
- Commands → no shell, 2 minutes each, from the system's temporary folder, never a checkout (selo-ops' own settings declare the « selo » marketplace with another machine's path)
- Git → `git var GIT_AUTHOR_IDENT` with `user.useConfigOnly`, `user.name` and `user.email` telling which one is missing; run in the existing folder, else in the person's home, never the API's own checkout; a folder not a repository yet with a conditional identity (`includeIf`) in the person's configuration counts as set, since git tells it only after `git init`
- What reads git, finds Claude Code and installs → a required dependency of the app with no default, a fake in the tests and the demo: the real ones are out of their reach
- Demo → every prerequisite present by default but the CLI mode, off as every demo starts (`bug-monitor` BR-17 shows it so): its line shows until « Activer » (selo-flow gains its user-scope entry); `DEMO_PREREQUISITES=missing` starts it with both plugins and git's identity missing, the first selo-feed installation failing, the next one succeeding, git's identity there once both are installed; `DEMO_PREREQUISITES=no-claude` with Claude Code not found too; the CLI mode is switched in « Réglages »
- Reading again → on opening, « Vérifier à nouveau », the focus and after an action; no polling

### Decided during build
- Which known marketplace counts as gone? → only one whose source is a folder of this machine; a repository's, or one in a form not read here, stays known (adding ours would replace its source, against BR-68)
- « Lancer les sessions en CLI » off in an add → its own `409 cli_launch_off` stays, checked after the other prerequisites (the web already words it)
- A conditional identity → any `includeIf` by folder or branch counts, whatever it includes before the add writes; checked again right after its `git init`, which is undone on a refusal, git's line shown from the refusal itself (limit: « Vérifier à nouveau » and the focus drop that line without knowing, the next add tells)
- git's configuration unreadable, a timeout, or a name git itself refuses → `502 git_failed` on the read, never an identity missing
- git not found on an add → the folder's own check, which needs git, answers `502 git_failed` first, nothing written
- What an installation leaves decides → a plugin there and enabled is a success whatever the exit code or a timeout; one already there runs nothing
- The window closed during an installation → `GET /v1/prerequisites` tells the plugin being installed (`installing`)
- What does « Réessayer » do? → it shows the source and the commands again, « Lancer l'installation » still the one click that runs them (BR-68; the commands may have changed, the marketplace being known by then)
- « the window regaining the focus » → the window's own focus event, beside the query library's, which only sees a hidden tab: a terminal beside the window is the usual case
- An existing folder not read yet → counts as needing a setup session, so its lines may narrow to selo-feed's once it is read
- The prerequisites unreadable (`502 git_failed`) → hold a rescan too, selo-feed's state being unread with the rest (limit: the read is one call)
- « Installation… » seen after the window or the page was reopened → goes at the next read, the focus or « Vérifier à nouveau » (no polling)
- A plugin off, installed from another marketplace than « selo » (a fork) → « non installé », no longer « désactivé »: « Installer » would add selo's beside it, not enable the fork again
- The refusal after `git init` → `409 prerequisites_missing` with `git` in the problem, what is missing there; `DEMO_PREREQUISITES=git-elsewhere` shows it
- A failed read with nothing missing → « Les prérequis n'ont pas pu être lus » and « Vérifier à nouveau » alone, no « Prérequis manquants » title

### At the landing, after `folder-trust`
- `api/test/trust/trust.routes.test.ts` (that branch) adds projects with no selo plugin installed: `409 prerequisites_missing` once both are merged. Its adds need `ctx.prerequisites.install` of selo-flow and selo-feed, and one more test: an add refused for trust, the folder trusted, the same add sent again, passes.
- Conflicts expected, both sides kept: `api/src/app.ts`, `api/src/demo.ts`, `api/src/shared/errors.ts`, `api/src/features/projects/projects.schema.ts`, `api/test/setup.ts`, `api/test/seed/demo.fixture.ts`, `api/test/seed/demo.testqueue.fixture.ts`, `web/src/features/projects/data/useAddProject.ts`; `api/openapi.json` and `web/src/api/schema.d.ts` generated again.

## Stages
1. api — `feat(selo-prerequisites): api — what an add needs, read before it, and a selo plugin installed on the person's click`
   - Open: `api/src/features/projects/projects.add.ts`, `api/src/shared/claude.ts`, `api/src/features/sessions/sessions.plugins.ts`, `api/src/app.ts`, `api/test/setup.ts`, `api/src/demo.ts`. Follow: `api/src/features/launches/launches.launcher.ts`.
2. web — `feat(selo-prerequisites): web — « Prérequis manquants » in « Ajouter un projet », each with its action`
   - Open: `web/src/features/projects/ui/AddProjectDialog.tsx`, `web/src/features/projects/ui/addProject.ts`, `web/src/features/projects/pages/ProjectsPage.tsx`, `web/src/features/settings/data/useSaveSettingsMutation.ts`, `.claude/rules/web/imports-projects.md`. Follow: `web/src/features/projects/data/useAddProject.ts`.

## Tests
- api, on fakes and temporary files alone (never `claude`, never the person's Claude Code or git configuration): each prerequisite missing in turn, and all present; a plugin installed for a project alone, installed but disabled, its files missing or unreadable; an add refused for each, no folder nor `.git` left; a rescan with selo-feed alone; an installation with the marketplace unknown (added, then installed), known elsewhere (never replaced), known with its folder gone; each command failing, a timeout, an exit 0 with nothing installed, then tried again; two at once; another plugin's name, no or a foreign `Origin` → refused, nothing run; no tool of the agents' catalogue installs or switches the CLI mode; the real git reader on a temporary `GIT_CONFIG_GLOBAL` (`GIT_CONFIG_NOSYSTEM`): name or email missing, a repository's own identity, a conditional one, git not found.
- web: pure helpers alone (the lines an add shows and their order, the reason of « Ajouter », an installation's failure by code).
- browser, on the demo alone, at 1280 and 390 px: everything present, the CLI mode turned on → no section, an add as today; `DEMO_PREREQUISITES=no-claude` → its line, « Installer » inactive; `DEMO_PREREQUISITES=missing` → the plugins' and git's lines, « Ajouter » disabled with its reason, « Installer » then « Annuler », a failed installation then « Réessayer », « Vérifier à nouveau »; the CLI mode off → « Activer »; a selo project to rescan → selo-feed's line alone.

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

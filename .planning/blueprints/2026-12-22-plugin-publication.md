# Selo plugins published on landing, and « Mettre à jour » for the projects behind

Pages: `projects` · Domain: `project`, `app`, `session` · Components: `tooling` (`scripts/`), `api`, `web`

Request #299, after #284. Today the version bump at a landing is not automatic: `landing.mjs` runs only the `land` commands of `selo.yaml`'s components, which the plugins are not, so guided-final-review landed in 0.170 with its two plugin fragments unfolded; `claude plugin update` is typed by hand. The « selo » marketplace is a local folder (selo-ops' main checkout), so publishing needs no push.

## Spec delta
- project + BR-43 — A landing on selo-ops' base branch (`session` BR-56) that changes a selo plugin gives it its next version once, in a commit of its own, folding every plugin changelog fragment committed there (a change since its last version with none, its tests aside, is a patch, so a release that failed is taken up by the next landing, and a version already moved past the change is not bumped again; a committed fragment being edited is left for the next landing, its plugin waiting when it has no other), whether or not the app's version moves; then, as after any commit on that branch, each selo plugin installed for the person in a version lower than the developed one (BR-38) is updated to it by Claude Code from the « selo » marketplace, only while that marketplace is selo-ops' main checkout on this machine; nothing is ever pushed, open sessions keep the version they loaded (`session` BR-101), and a failed update changes nothing of the landing, shows (`app` FR-22) and is tried again after the next commit.
- project + BR-44 — « Mettre à jour » on a project « En retard » (BR-40) starts, on the person's click alone, one session in its main checkout running `/selo-flow:setup update` (`session` BR-24), whose questions and commit wait for the person's answer in that session; it is refused with its reason, nothing started, while an update session of the project is starting or still open (neither archived, « Job done », « Arrêtée » nor « Tour terminé » with no live process), while a landing session of the project runs or starts (`session` BR-49), and when the installed selo-flow is not newer than the project's version, since the update brings a project to the installed one; an update session gone on under another id after a `/clear`, or started with no id known, is not followed, so a new one can start.
- project ~ BR-40 — « … is brought up to date by `/selo-flow:setup update`, which Selo Ops offers to copy and never launches. » → « … is brought up to date by `/selo-flow:setup update`, which Selo Ops offers to copy or to launch (BR-44). »
- session ~ BR-24 — « … a project's setup (`project` BR-31), or a worktree's landing (BR-47) … » → « … a project's setup (`project` BR-31) or its update (`project` BR-44), or a worktree's landing (BR-47) … »
- session ~ BR-68 — « … an « Action suivante », « Lancer le merge », « Tout merger ») or by a first message … » → « … an « Action suivante », « Lancer le merge », « Tout merger »), by a project's « Mettre à jour » (`project` BR-44) or by a first message … »
- app ~ FR-08 — « « Plugins selo » (FR-44), read-only, with no such line » → « « Plugins selo » (FR-44), which sets nothing, with no such line »
- app ~ FR-22 — « … in red « Build {cible} en échec, l'ancien build est servi » (failed), which a click unfolds … (« code {code} » left out when no command ran) … » → « … in red « Build {cible} en échec, l'ancien build est servi » (failed), or « Mise à jour des plugins selo en échec, l'ancienne version reste installée » (`project` BR-43), which a click unfolds … (« code {code} » left out when no command ran, or when it is 0: a plugin update whose version did not move) … »
- app ~ FR-44 — « « Plugins selo » of « Réglages », read-only, says … » → « « Plugins selo » of « Réglages », which sets nothing, says … »
- app ~ FR-45 — « … and `/selo-flow:setup update` with « Copier »; a session with its state … » → « … and `/selo-flow:setup update` with « Copier » and « Mettre à jour » (`project` BR-44, as `projects` FR-41), and above the projects « Tout mettre à jour », which asks « Lancer {n} sessions de mise à jour ? » (« Une par projet ; chacune attend ton oui avant son commit. »), then starts one session per project that has none open, one after the other, a refused project keeping its reason on its row and never stopping the others; a session with its state … »
- projects + FR-41 — « Mettre à jour » shows on the « selo » line of a card « En retard » (FR-40), without the card's own click (FR-04), and in « Configuration selo » (FR-32): it starts the project's update (`project` BR-44) with the toast « Mise à jour selo lancée dans {projet} » and « Voir la session », which opens it in Sessions live; while that session is open « Mise à jour en cours », a link to it, takes the button's place; the button is disabled while « Lancer les sessions en CLI » is off or unread, with `sessions-live` FR-60's reasons, a launch the quota holds asks first (`session` BR-68), and a refusal says its reason in a toast.
- projects ~ FR-32 — « … the command `/selo-flow:setup update` with « Copier » (`project` BR-40), its languages … » → « … the command `/selo-flow:setup update` with « Copier » (`project` BR-40) and « Mettre à jour » (FR-41), its languages … »
- projects - Non-goal: « Launching `/selo-flow:setup update` from Selo Ops: the command is copied. »

## Business decisions
- A plugin changed with no fragment → a patch version titled by its commit's subject (else its installed version would never move).
- A plugin update that fails → the landing stands, the failure shows in the builds' banner with its output (the work is landed; only the install is late).
- « Tout mettre à jour » → in « Réglages » › « Plugins selo » only, after one confirmation, one session per project (the list of the projects behind is there; several sessions start at once).
- The update's commit → never made without the person's yes, « Mode auto » included, as `/selo-flow:setup update` already asks it.
- « Copier » → kept beside « Mettre à jour » (a terminal, or the CLI mode off).

## Technical defaults
- Where the bump runs → `scripts/land.mjs after`, through `plugin-version.mjs`, before the app's own release and independent of it (`VERSION` changed, no entry, or a failed bump of either never skips the other); only tracked, clean fragments; a plugin with no fragment is compared with the commit that last moved its version, not with `before`; a failed commit puts its files back.
- Its commit → `tools(tooling): release {plugin} {version}[ and {plugin} {version}]`, body `Spec: none (plugin release)`, made with `--only`; the dead `land` lines of the plugins' `CLAUDE.md` go.
- Where the update runs → a `plugins` target of `scripts/rebuild-dist.mjs` (hooks on `main`, held during a landing, its lock, log and state reused), so a commit straight on `main` updates too.
- The update → `claude plugin marketplace update selo`, then `claude plugin update {name}@selo --scope user` per plugin behind, each with a timeout; versions compared as numbers, installed ones read in Claude Code's plugin files under `CLAUDE_CONFIG_DIR` or `~/.claude`; checked again afterwards, still behind counting as failed; nothing behind or not installed: nothing run.
- Another marketplace source (GitHub, another folder) → nothing run, one log line; project scope installs are left alone (none here).
- First landing → this work's own `after` publishes guided-final-review's two waiting fragments: no catch-up step.
- api → `POST /v1/projects/{id}/selo-update` (`isAutoMode`, `isQuotaOverride`) on the setup launch, `201` the session, `409` `update_running`, `landing_running`, `not_behind`, `plugin_not_newer`, `cli_launch_off`, `quota_near`; « all » is the web calling it per project in turn, the quota asked once.
- The update session → its id kept per project in `app_settings`, one start at a time per project, given with each project behind by `GET /v1/plugin-versions`; named « {dossier} · mise à jour selo »; `PendingBuild`'s target gains `plugins`.
- « Mode auto » → the browser's remembered choice, as « Ajouter un projet ».
- Rules to update → `versioning.md`, `rebuild-on-landing.md`, `api/builds.md`, `web/across-features.md`.

### Decided during build
- A no-fragment plugin's change → counted from the commit that last moved its version, not from `before` (review: a failed release was lost, its hold gone); a change landed after a version moved by hand is a patch too.
- Several commits on a plugin with no fragment → one patch version, an entry per commit subject (nothing lost, still one version).
- A committed fragment another session is editing → left, said in the output; a plugin with no other fragment waits for the next landing, no patch in its place.
- One plugin that cannot be released (malformed fragment, dirty `plugin.json` or `CHANGELOG.md`) → named, exit 1, the other plugin and the app still released.
- Whether an update failed → the versions installed afterwards decide, not the exit codes; every command runs even when one before it failed, 2 minutes each.
- `claude` → `CLAUDE_BIN`, else the PATH, as the API, with no shell (a timeout ends the program itself).
- The update installs the main checkout's working tree, other sessions' uncommitted edits included, as the builds do (a deliberate shortcut, said in `rebuild-dist.mjs`).
- The refusals' order → `update_running` first (a session that wrote the new version still waits for its commit's yes), `landing_running` last, right before the start (the quota's read may take seconds).
- `not_behind` → a project of unknown version too (no `selo:` field, or no marketplace); `plugin_not_newer` → no selo-flow installed too.
- « The installed selo-flow » → the install a session of that checkout loads (its project's, else the person's), not the highest one listed.
- An update session gone on under another id after a `/clear`, or started with no session id known → not followed, a new update can start (a deliberate shortcut).
- The demo → harbor-mobile goes from « Plus récente » to « En retard », so that « Tout mettre à jour » shows one update refused (its release train runs); no demo project reads « Plus récente » any more.
- « Tout mettre à jour » with nothing to start (every project behind has its session open or starting) → shown disabled; one already open is left out of the count its confirmation gives.
- A single « Mettre à jour » refused in « Réglages » → a toast alone, as on the card; only « Tout mettre à jour » leaves its reasons on the rows, until the next start of that project or the window's close (a deliberate shortcut: nothing stored).
- « Tout mettre à jour » at the quota's threshold → asked once; a no refuses every project left, each with that reason.
- The window closed while « Tout mettre à jour » runs → the starts go on.
- The failure's exit code → left out of the banner when 0, for a plugin update whose version did not move.
- The card → its button covers it whole, the « selo » line and « Mettre à jour » over it as siblings (never a button inside a button).

## Stages
1. tooling — `feat(plugin-publication): tooling — a landing releases the selo plugins it changed and updates the installed ones`
2. api — `feat(plugin-publication): api — a project's selo update session and the plugins' failed update`
3. web — `feat(plugin-publication): web — « Mettre à jour » for one project or all, the plugins' failed update`

## Tests
- tooling: `after` with a fragment, two plugins, none but a change (patch), tests only, version already moved, an old waiting fragment, `VERSION` moved or no app entry, a malformed or uncommitted fragment, a failed commit; update run when behind, not when equal, newer, not installed or another source, failure recorded then cleared, held during a landing. A fake `claude` and a temporary config folder: never the person's.
- api: launch and command; each refusal; two clicks at once; an ended, archived or stopped update session allows a new one; detached project; `plugins` pending target read.
- web: pure helpers only (the button's state and reason, the « all » outcome per project).
- browser: demo at 1280 and 360 px: card, « Configuration selo » and « Réglages » list, one update, all with one refused, « Mise à jour en cours » opening its session, the CLI mode off, the plugins' failure banner.

## Progress
- [x] Stage 1 — tooling
- [x] Stage 2 — api
- [x] Stage 3 — web
- [x] Review
- [x] Browser test
- [x] Spec merged

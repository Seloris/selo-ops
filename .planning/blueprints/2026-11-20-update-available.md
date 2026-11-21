# Update available

Pages: none · Domain: `app`, `desktop` · Components: `api`, `web`, `desktop`

## Spec delta
- app + BR-01 — A version is newer than another when its MAJOR is greater, or its MAJOR is equal and its MINOR greater, each compared as a number (0.10 comes after 0.9), so that a two-digit minor never reads as older.
- app + FR-27 — Beside the version (FR-03), the header shows « Mise à jour disponible · {version} », small, in the accent colour (below 640 px its icon alone, named on hover), read again every 5 s, while the interface or the API last built on landing (FR-22) is newer (BR-01) than the interface or the API this page runs, or, in the desktop app, its installer is newer than the app (`desktop` FR-10); {version} is the newest of them; a page served by the dev servers compares no interface nor API, so that a reload never offers what it cannot bring.
- app + FR-28 — A click on the badge opens a small panel under it: « Version {version} disponible », « Tu utilises la v{version in use} » (the interface's, or in the desktop app the app's own when its installer is offered, `desktop` FR-10), then the entries of the app's changelog for every version after the one in use up to {version}, newest first under their version heading, read when the panel opens (« Aucune entrée dans le changelog » when none), and « Mettre à jour »; Échap or a click outside closes it.
- app + FR-29 — In a browser, « Mettre à jour » reloads the page; when the API built is newer than the running one and the desktop app started that API in « Build » mode, it first has the desktop app restart it as « Redémarrer l'API » does (`desktop` FR-04), the button reading « Mise à jour… », disabled, until the API answers again (with its new version, or after a failed read when restarted on the same version), a minute at most, then reloads; otherwise it reloads only.
- app ~ Non-goal: « Running the install or the rebuild from Selo Ops: the banner names the command, the person runs it. » → « Running the dependency install or the rebuild from Selo Ops: the banner names the command, the person runs it. »
- app + Non-goal: « An update that runs by itself or downloads anything: only « Mettre à jour » runs one, and only what this machine built on landing is offered. »
- desktop ~ BR-01 — « Only the pages of Selo Ops' own local addresses may drive the app's badge and notifications, so that no other page can. » → « Only the pages of Selo Ops' own local addresses may drive the app's badge, its notifications and its update, so that no other page can. »
- desktop + BR-02 — The app runs only the newest installer of its own checkout's `dist/`, and only when it is newer than itself (`app` BR-01), chosen by the app, never named by the page, so that no page can make it run another program.
- desktop + FR-10 — In the app's window, « Mettre à jour » (`app` FR-28) launches the installer of `dist/` when it is newer than the app (BR-02), then the app quits, stopping what it started, so that the installer can replace it; a launch that fails shows « Impossible de lancer l'installeur : {raison} » in the panel, the app kept running; when only the interface or the API built is newer, it restarts the API as « Redémarrer l'API » does (FR-04) and reloads once the API answers again, a minute at most, as `app` FR-29 waits for it.

## Business decisions
- What « available » means → a newer build of this machine's checkout on landing (API, interface, installer); nothing downloaded (request)
- Where it shows → a discreet badge beside the version, its panel with the changelog of the versions in between (request)
- « Mettre à jour » → browser: reload, the API restarted first through the desktop app when it runs it in Build; desktop: the installer when newer, else restart and reload (request, decision 4 as written)
- After the installer → the app does not reopen by itself; the person starts it again (a relaunch chained to the installer cannot be tested without running it)
- Dev servers → never offer an interface or API update (a reload cannot update them)

### Decided during build
- Version in use in the desktop app when its installer is offered → the app's installed version, the panel's changelog running after it (the interface may already run the installer's version after a reload or a restart: it would name that version and list no entry; review finding)
- How the installer runs → its own window (`msiexec /i`, not silent), Windows asking for the administrator's yes as it does by hand (the person sees the install and can cancel it; a silent install would need the elevation anyway)

## Technical defaults
- Detection → the latest built versions join the health read the header already polls every 5 s (no new route, no new poll)
- Built versions → the rebuild script records, for each target it builds, the VERSION it built, beside its pending state; no state file → no version, no badge
- Installer version → the rebuild passes the root VERSION (as MAJOR.MINOR.0) to the desktop build and copies the installer it just built, not any left in the bundle folder; the API picks the newest installer of `dist/` by numeric version from its name; shortcut: an installer caps MINOR at 255, a scheme change then
- Restart in a browser → the desktop app gives the API its own program's path when it starts it in Build; the API's restart route starts that program with its restart command, detached, and answers at once; without it, a refusal the web reads as reload only
- Installed app version → Tauri's own app version, read by the page under the existing capability; the install command takes no argument, checks the installer again in Rust, and starts it detached, outside the process tree the app stops on quit
- Changelog → the API returns the app checkout's changelog text on request; the web filters it with the projects page's existing changelog parser
- Wait after restart → the health read until its version changes, 60 s at most, then reload anyway
- Demo → treated as built for this check: its API reports the next minor for the API, the interface and the installer, a seeded changelog section, and refuses the restart (reload only), for the browser test

### Decided during build
- Health shape → `built: { api, web, installer }`, each MAJOR.MINOR or null, on `/health` (one object the web compares; the API does no comparison itself)
- State file → `versions: { api, web, desktop }` beside the targets' commits and `pending`, written by `scripts/rebuild-dist.mjs` in stage 1 (the producer of what the API reads); passing VERSION to `tauri build` and copying only the just-built MSI stay in stage 3
- Installer name → `Selo Ops_{M}.{m}.{p}_{…}.msi` (Tauri's, checked on the host's `dist/`); any other file ignored
- Routes → `GET /v1/builds/changelog` (`{ text }`, the checkout's `.planning/changelog.md`) and `POST /v1/builds/restart` (202 once the program started; 409 `api_restart_unavailable` without it; 502 `api_restart_failed`), in the existing builds feature (no new feature folder)
- Desktop program → env `SELO_DESKTOP_EXE`, started detached as `{exe} --restart`; stage 3's Build launch sets it
- Demo → its own state file, an empty `Selo Ops_{next}.0_x64_en-US.msi` and a seeded changelog in its temporary folder, read by the real readers; `REBUILD_STATE_FILE` still overrides the state file
- Dev servers in the web → `import.meta.env.DEV` and a mode other than `demo` (the demo runs on Vite too and reads as built)
- Desktop app version → the page invokes Tauri's `plugin:app|version` through the existing bridge; stage 3 grants `core:app:allow-version` to the `selo-ops` capability; a refused read offers no installer
- Install command → `install_update`, no argument, invoked by the page; its rejection's text is the reason shown; stage 3 implements it
- Desktop restart → the same `POST /v1/builds/restart` as in a browser (the Build launch sets `SELO_DESKTOP_EXE`, stage 3), then the same wait and reload; no Tauri restart command
- API back after a restart → its version changed, or it answers after a failed read (restarted on the same version, as in the desktop app when only the interface is newer); 60 s at most; the health read every 250 ms, not every second, so that a fast restart on the same version still shows one failed read (review finding); the wait a pure function of `update.ts`, its read, pause and clock injected, tested
- msiexec → started by its full path, `{SystemRoot}\System32\msiexec.exe` (`C:\Windows` when `SystemRoot` is missing): a bare name is looked up in the app's own folder first (review finding)
- Badge trigger → the shared `Dropdown` with a new `tone="accent"` (its Échap and click outside reused), `RefreshIcon`; entries' kinds in the journal's `--log-*` tokens
- Installer in Rust → `{checkout}/dist/`, the name read as the API reads it with the standard library (no regex crate), (MAJOR, MINOR) compared as numbers; started detached (`DETACHED_PROCESS`, new process group), then `app.exit(0)`, whose quit stops the API it started; the rejection's text is the reason alone (the web adds « Impossible de lancer l'installeur : »)
- Tauri version → `scripts/rebuild-dist.mjs` writes `{ "version": "{M}.{m}.0" }` to `.claude/local/tauri-version.json` and passes it to `tauri build --config`, `tauri.conf.json` unchanged (`0.1.0` for dev and hand builds); a VERSION not MAJOR.MINOR, or no `Selo Ops_{M}.{m}.0_*.msi` after the build, marks the target failed; the version is read once per target, so that a landing mid-build does not split it
- Badge panel at phone width → the shared `Dropdown`'s phone rule of `align="end"` (the panel spans the screen, 16 px gutters, under the trigger, at 600 px and less) given to a start-aligned panel by a new `isWideOnPhone`, the badge alone using it: it ran 80 px past the right edge at 360 px (browser test)
- `SELO_DESKTOP_EXE` → `std::env::current_exe()`, set only on the « Build » launch (the dev servers' API has no restart); unreadable → not set, the restart refused and the page reloads only

## Stages
1. api — `feat(update-available): api — built versions in health, the app's changelog, an API restart through the desktop app`
2. web — `feat(update-available): web — « Mise à jour disponible » badge, its panel and « Mettre à jour »`
3. desktop — `feat(update-available): desktop — the installer launched from the window, versioned on landing`

## Tests
- api: health reports the built versions (state with versions; missing or malformed state → null; the newest installer by numeric version, foreign files ignored, 0.10 over 0.9); changelog route (file text, missing file → empty); restart route (starts the stubbed program with its restart command, refused without one); never the real exe
- web: the pure module: newer (0.10 over 0.9, equal, null), the update offered by context (browser, desktop, dev servers → none) and its action (install, restart then reload, reload), the changelog versions in between; no `*.test.tsx` (web CLAUDE.md)
- desktop: newest installer picked from a temp folder by version, refused when not newer than the app, the installer's command line built; the spawn stubbed, never the real msiexec (request 5); by hand on the host, after landing: none run here (no real installer)
- browser: demo at 1280 and 360 px: the badge with its version, its icon alone at 360; the panel lists the seeded entries; « Mettre à jour » reloads (restart refused); with a stubbed `window.__TAURI__` (app older than the installer), the install command called once, a rejection showing its French error, the page kept

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Stage 3 — desktop
- [x] Review
- [x] Browser test
- [x] Spec merged

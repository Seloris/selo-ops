# Desktop app

Pages: none · Domain: `desktop` (new) · Components: `api`, `web`, `desktop`

## Spec delta
- desktop + FR-01 — Selo Ops installs on the host machine as a Windows app of its own, « Selo Ops », whose window shows the same pages as the browser and whose icon sits in the notification area while it runs.
- desktop + FR-02 — At start, the app opens Selo Ops in the mode it remembers, « Build » by default: the API serving the built interface on a single address; « Dev »: the project's dev servers; a mode whose address already serves Selo Ops is reused, nothing started.
- desktop + FR-03 — A click on the tray icon shows the window, or hides it when it is in front; the window's close button hides it, and the app and what it started keep running.
- desktop + FR-04 — The tray menu offers « Ouvrir », « Mode » with « Build » and « Dev » (a switch stops what the app started and starts the other mode), « Redémarrer l'API » (restarts what the app started), « Lancer au démarrage de Windows » (a check, on after the first launch) and « Quitter », which stops what the app started, never a server it found running.
- desktop + FR-05 — The taskbar button carries the count of sessions « à traiter » (`session` BR-04) as a badge, and the tray icon a dot with the tooltip « {n} sessions à traiter »; at zero, neither.
- desktop + FR-06 — While the window is hidden or not in front, a session that enters a state the bell checks, or a flagged session with « Me notifier » on (`app` FR-05, FR-07), raises a Windows notification naming its state and its project, with its request; a click shows the window on the session's detail.
- desktop + FR-07 — A second launch of the app brings its window to the front instead of starting another; a `selo://{path}` link opens `{path}` of Selo Ops in the window.
- desktop + FR-08 — A start that fails (Node missing, the build missing, a port held by another program) shows its reason in the window with « Réessayer », nothing left running.
- desktop + BR-01 — Only the pages of Selo Ops' own local addresses may drive the app's badge and notifications, so that no other page can.
- desktop + Non-goal: « Installers built anywhere but on the host (CI, packages, a download page): the host builds its own. »

## Business decisions
- How the app starts → a « Mode » in the tray menu, « Build » by default, « Dev » to test quickly (the person's answer)
- The window's close button → hides it to the tray; only « Quitter » stops (a tray app)
- Start at login → a menu check, on after the first launch, unchecked at will
- Notifications → native Windows ones, the bell's states, only while the window is not in front (WebView2 has no web push; `app` FR-16 the same way)
- Where its rules live → a new domain sheet `desktop`: no route of the front holds them

## Technical defaults
- The component → `desktop/`, Tauri 2 (Rust), added by `/selo-flow:setup component desktop` before the build; official plugins autostart, single-instance, deep-link, notification
- « Build » → `node api/dist/server.js` on the base port; the API serves `web/dist` (static files, `index.html` for any other GET outside `/v1`) only when `server.ts` passes the folder, never in tests' default context nor the demo
- « Dev » → `node selo-run.mjs` (api and web dev servers), the window on the web's base URL; stopped with `selo-run.mjs --stop`
- The checkout → the one where `npm run tauri build` ran, compiled in (shortcut: tied to that folder, a setting once another path is needed; a `technical-debt.md` line)
- Readiness → the health route polled, 30 s at most, then FR-08
- Process stop on Windows → the whole tree of what the app started (`taskkill /T`), never a found server
- The mode → a small JSON in the app's config folder
- The bridge → `withGlobalTauri`; commands `set_badge(count)` and `notify(title, body, url)`, the capability granting them to `http://localhost:3000` and `http://localhost:5173` alone (BR-01)
- The badge → the taskbar overlay icon drawn from the count (Windows has no badge count), a second tray icon with a dot
- The web side → the count and the transitions computed from the sessions list read at the shell level whatever the page, sent only when `window.__TAURI__` exists; the first read raises nothing (`app` FR-15)

### Decided during build
- The page's `/api` calls in « Build » → the API strips the `/api` prefix itself when it serves the folder, as the dev server's proxy does (the client's base URL is `/api`; without it no call would reach the API)
- The folder → `WEB_DIST_DIR`, read by `config.ts`, passed by `server.ts` alone (tests pass their own; the demo never)
- An unknown `/v1/…` in « Build » → stays Express's 404 as today, never the page (the API has no JSON 404 for an unknown route; not this work's to add)
- « Not in front » → the window without the focus (`document.hasFocus()` false) when the list is read: hidden, minimised or behind another window alike
- The notification's text → the push's (`app` FR-05): « {state} · {project} », the request, the session's detail as its link
- The shell's read of the sessions → enabled only in the desktop app's window: a browser page polls nothing more than today
- The notifications → `tauri-winrt-notification` (the Tauri organisation's Windows toasts, which its notification plugin wraps) instead of `tauri-plugin-notification`, whose desktop side exposes no click: FR-06's click needs it; a dev build shows them under PowerShell's identity, an installed app under its own
- « Dev » → `node selo-run.mjs web` (the web and the API it needs), ready once `http://localhost:5173` serves Selo Ops; stopped by its process tree alone, never `selo-run.mjs --stop`, which would also stop the servers of this checkout's run it reused; a run that resumes another slot (selo-run keeps the checkout's last free slot) is read from its `SELO_RUN` line and fails at once with its reason, « Build » to use instead (the bridge's origins are the base ports alone)
- Readiness and « reused » → a plain HTTP GET of `/` on the mode's address, expecting a 200 whose page is titled « Selo Ops »: a dev API without the interface or another project's server on the port is « pris par un autre programme » (FR-08), never reused
- The start page → a small local page of the app (`desktop/src/index.html`), the reason in its URL's fragment, read on load and on each fragment change, « Réessayer » calling the app's `retry` command, granted to that page alone
- The app's settings → `desktop.json` in its config folder, `{mode, isAutostartSet}`: the autostart is turned on once, at the first launch of an installed (release) build, then left to the menu's check; a dev build never turns it on
- The badge and the notifications while the window is hidden → the shell's read of the sessions keeps its 5 s interval in the background (the sessions page's own read does not)
- A click on the tray icon → « in front » counts a focus lost less than 400 ms before, since the click in the notification area takes the focus before it arrives
- The badge → a red disc with the count in white drawn in code (1 to 9, then « 9+ »), the tray's dot drawn on the app's icon: no extra image files
- One start at a time → a restart or a mode switch asked during a start waits for it; « Quitter » waits for a start under way, then stops what it started
- Hidden window → WebView2 slows a hidden page's timers, so a notification may come up to about a minute late while the window is hidden (no setting turns it off on Windows); checked by hand

## Stages
1. api — `feat(desktop-app): api — serves the built interface`
2. web — `feat(desktop-app): web — badge and notifications through the desktop bridge`
3. desktop — `feat(desktop-app): desktop — Windows tray app on Tauri`

## Tests
- api: with the folder, `/` and a client route (`/projects`) answer `index.html`, a file answers itself, an unknown `/v1/…` stays a JSON 404; without it, `/` is a 404 as today
- web: the bridge sends the « à traiter » count on each read; a notification on entering a checked state only, none on the first read, none while the window is in front; nothing called without `window.__TAURI__`
- desktop: `cargo test` on the mode file and the badge text; the tray, the modes, the autostart, the deep link and the notifications checked by hand on the host (no automated driver for a native window)
- browser: the app in a browser unchanged (no bridge, no error), at 1280 and 360 px

## Progress
- [x] Stage 1 — api
- [x] Stage 2 — web
- [x] Stage 3 — desktop
- [x] Review
- [x] Browser test
- [x] Spec merged

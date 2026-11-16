# Desktop app

Pages: none · Domain: `desktop` (new) · Components: `api`, `web`, `desktop`

## Spec delta
- desktop + FR-01 — Selo Ops installs on the host machine as a Windows app of its own, « Selo Ops », whose window shows the same pages as the browser and whose icon sits in the notification area while it runs.
- desktop + FR-02 — At start, the app opens Selo Ops in the mode it remembers, « Build » by default: the API serving the built interface on a single address; « Dev »: the project's dev servers; a mode whose address already answers is reused, nothing started.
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
- [ ] Stage 1 — api
- [ ] Stage 2 — web
- [ ] Stage 3 — desktop
- [ ] Review
- [ ] Browser test
- [ ] Spec merged

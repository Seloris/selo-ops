# Logo states

Pages: none · Domain: `app`, `desktop` · Components: `web`, `desktop`

## Spec delta
- app ~ FR-03 — « the app's icon (a ring around a dot on a night tile) » → « the app's icon at rest (a dark green robot chip waving on a mint tile, FR-24) »
- app + FR-24 — The app's icon takes one of four looks from the open, not archived sessions, the most urgent first: « question » (the robot under a question mark) while one is « à traiter » (`session` BR-04); « au travail » (the robot thinking) while one is « En cours » or « Démarrage… »; « terminé » (the robot cheering under sparkles) for 10 minutes after one entered « Job done » or « Tour terminé »; else « au repos » (the robot waving); the bug monitor and the dev agents count only for « question »; in a browser tab and in the notification area each look is a simplified drawing of itself, so that it stays readable there.
- app + FR-25 — The browser tab's icon shows the look of FR-24, the tab in front or not, changing on each read of the sessions and when « terminé » ends; the installed app's, the notifications' and the header's icon stay the one at rest.
- desktop ~ FR-05 — « The taskbar button carries the count of sessions « à traiter » (`session` BR-04) as a badge, and the tray icon a dot with the tooltip « {n} sessions à traiter »; at zero, neither. » → « The tray icon and the taskbar button show the look of `app` FR-24; the taskbar button carries the count of sessions « à traiter » (`session` BR-04) as a badge over it, and the tray icon the tooltip « {n} sessions à traiter »; at zero, neither, so that the sessions' state reads without opening the window. »
- desktop + Non-goal: « A state icon in the Start menu, on a shortcut or in the installer: they keep the icon at rest. »

## Mockup
Source art validated by the person, used as is: [au repos](./assets/logo-states/idle.svg), [question](./assets/logo-states/question.svg), [au travail](./assets/logo-states/working.svg), [terminé](./assets/logo-states/done.svg).

## Business decisions
- How long « terminé » shows → 10 minutes from the session's own last update, then « au repos » (the same on every device and after a reload; long enough to catch it back from a short break)
- What counts as « terminé » → « Job done » and « Tour terminé » (the agent finished, nothing waits); an agent « En attente » or « En pause » does not
- Bug monitor and dev agents → count for « question » only (their always-on background work would hold « au travail »; their waits still count, as the badge's count does)
- The tray's red dot → dropped (« question » shows exactly when the count is above zero, and a quarter-size dot hides a 16 px face); the count stays on the taskbar badge and the tooltip
- Header, installer, Start menu, notifications, installed web app → the icon at rest, static (the request; a header logo changing under the eye distracts)

## Technical defaults
- Rasters (PWA PNGs, the Tauri set, the tray's state PNGs) → `tauri icon` of the Tauri CLI already in `desktop/` (takes an SVG, `-p` for custom sizes); no new dependency; `npm ci` in `desktop/` and `web/` first
- Small variants → derived by hand from the source: a thick « ? », one big thought bubble, bigger sparkles, arms and blush dropped; used for the favicon and the tray; the four full looks stay as is under `web/public/`, `icon.svg` being « au repos »
- `badge-96.png` → a derived one-colour white silhouette (head and antenna) on transparent, as the web push badge requires
- The look → computed once in the web, a pure function beside the badge's count, sent with it through `set_badge`; Rust parses it into an enum and refuses an unknown value (the page is remote)
- « terminé » ending → a clock tick (30 s) re-evaluates the look, so it falls back without a new read; the sessions query runs on every browser page, in the background, for the favicon
- Tray and taskbar → 32 px state PNGs embedded in the exe, the tray icon swapped, `set_icon` on the window for the taskbar button, the count overlay unchanged; the dot code removed

### Decided during build
- Small variants' drawing → `web/public/favicon-{look}.svg` on a 32 grid: the head enlarged and lowered, legs dropped with the arms and blush, a thicker « ? », one big bubble in the darker `#10B981` instead of the source's pale mint `#6EE7B7` (the mint vanished on the mint tile at 16 px), bigger sparkles; checked rendered at 16, 24 and 32 px on light and dark (each look tells apart at 16 px)
- Header mark at 28 px → the full « au repos » drawing, not its simplified one (FR-03 names the waving robot; FR-24's simplified drawings serve the tab and the tray, its wording narrowed to them)
- Taskbar button's look → `set_icon` on the window sets its small icon (WM_SETICON ICON_SMALL: the title bar, likely Alt+Tab); its big icon, which the taskbar may use, is not set (Tauri does not expose it, raw Win32 would need a new crate): whether the taskbar button follows the look is a host check
- Header mark → an `<img>` of `public/icon.svg` instead of the inline SVG, its `--brand-tile`, `--brand-ring` and `--brand-dot` tokens removed (one drawing, no copy to keep in step)
- `set_badge` → sends `look` from stage 1, on each read and each change of look; the Rust command ignores the extra argument until stage 2 parses it
- First paint of the tab → `index.html` links `favicon-idle.svg`, swapped once the sessions are read
- Desktop app icon set → `128x128.png`, `icon.png` and the `.ico`'s 48 to 256 px layers from `web/public/icon.svg`; `32x32.png` and the `.ico`'s 16, 24, 32 px layers from `favicon-idle.svg` (the simplified drawing reads better than the full one at those sizes); the `.ico` assembled from those PNGs (PNG layers, valid since Vista) by `desktop/scripts/icons.mjs`, committed, which rebuilds the whole set and the tray's PNGs (a bare `npx tauri icon` would undo the small layers)
- Tray and taskbar PNGs → `desktop/src-tauri/icons/tray-{look}.png`, `tauri icon -p 32` of `favicon-{look}.svg`; the tray starts on « au repos » until the page's first `set_badge`
- `set_badge` → `look` optional, parsed by serde into `Look` (lowercase, the page's four strings): an unknown one fails the call; an absent one (a new exe on a page built before the looks, app FR-22) still sets the badge and the tooltip, the icons left as they are
- « terminé » ending → one timer at the instant it ends (`doneEndsAt`, the latest end of its sessions), no 30 s tick: the shell re-renders only then
- The favicon's swap → no hook test: the web has no DOM test setup and its `CLAUDE.md` forbids component tests (jsdom would be a new dependency); the end's instant is a pure function tested with a fixed clock, the `<link rel="icon">` swap left to the browser test
- Sessions query → its `enabled` option dropped: the shell reads it on every page now, so nothing gated it

## Stages
1. web — `feat(logo-states): web — robot chip logo, favicon following the sessions' state`
2. desktop — `feat(logo-states): desktop — robot chip app icons, tray and taskbar following the sessions' state`

## Tests
- web: the look's function: priority question > au travail > terminé > au repos; « terminé » ends 10 min after the update (fixed clock); bug monitor and dev agent working ignored, their wait counted; closed and archived ignored; the favicon swaps on a new look and when « terminé » ends with no new read. Assets: each look rendered at 16, 24 and 32 px and inspected; a mushy « ? », bubble or sparkle reworks its small variant
- desktop: `cargo test`: the look argument parsed, an unknown one refused; tooltip and badge text unchanged. By hand on the host: the tray icon in each look at 100 % and 150 % scaling, the taskbar button with its badge, the Start menu and installer icon at rest
- browser: on the demo, the favicon in each look; the header logo at 375 and 1440 px, Clair and Sombre

## Progress
- [x] Stage 1 — web
- [x] Stage 2 — desktop
- [x] Review
- [x] Browser test
- [x] Spec merged

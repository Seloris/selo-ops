# desktop — Windows tray app: Selo Ops in a window of its own, on the host machine

```component
kind: worker
stack: tauri
layers: [config, process, tray, bridge]
commands:
  build: cargo build --manifest-path src-tauri/Cargo.toml
  test: cargo test --manifest-path src-tauri/Cargo.toml
  lint: cargo clippy --manifest-path src-tauri/Cargo.toml -- -D warnings
```

All commands run from this component's path. `build` is a debug build, no installer: fast enough for a stage's checks. The installer (`.msi`) is built on landing by the root's rebuild hook, or by hand (« Local run »). No `serve`: `selo-run.mjs` never starts this component; the app starts Selo Ops itself (`desktop` FR-02).

## Structure

A Tauri 2 app whose window loads Selo Ops from its local address: it ships no UI of its own beyond its start page, so most UI changes need no rebuild.

```
package.json              the Tauri CLI only (`npm run tauri dev`, `npm run tauri build`)
scripts/icons.mjs         rebuilds `src-tauri/icons` from the web's drawings
src/index.html            the start page: « Démarrage de Selo Ops… », then a failed start's reason and « Réessayer » (`desktop` FR-08)
src-tauri/
  Cargo.toml
  build.rs                the app manifest: its commands callable only where a capability grants them
  tauri.conf.json         the window (built by lib.rs, for its new-window and permission handlers), the bundle (msi), the plugins' settings, `withGlobalTauri`
  capabilities/           `selo-ops.json`: what the remote page may call, `set_badge`, `notify`, `install_update`, `set_mode`, `mic_blocked` (Windows' microphone switches, `desktop` FR-13), `keep_awake` (a 5 min lease, `desktop` BR-07), `pick_folder` (Windows' folder picker, `desktop` FR-14; the dialog plugin's own commands are granted to no page) and Tauri's app version, for Selo Ops' local addresses only (`desktop` BR-01); `local.json`: `retry` for the start page
  icons/                  the app's icons at rest (`icon.svg` of `../web/public` above 32 px; `32x32.png` and the `.ico`'s 16 to 32 px layers from `favicon-idle.svg`), and `tray-{look}.png`, the four looks at 32 px from `favicon-{look}.svg`, embedded for the tray and the window; all rebuilt by `node scripts/icons.mjs` after a change of those drawings, never by a bare `npx tauri icon`, which would put the full drawing in the small layers; the taskbar's badge is drawn in code
  src/
    main.rs               entry point, calls lib::run
    lib.rs                builder: plugins, tray, window (its new-window and permission handlers, `desktop` FR-12, BR-06), commands
    {module}.rs           one module per layer: process, tray, bridge
```

The layers, in the order a stage implements them: `config` (`tauri.conf.json`, capability, icons), `process` (starting, watching and stopping what the app launches, the mode), `tray` (icon, menu, badge), `bridge` (the commands the page calls, and the exe's command line).

## Conventions

- **Rust stable**, edition 2021, `clippy` clean with `-D warnings`; no `unwrap()` or `expect()` on a path that can fail at run time (a missing Node, a port taken): the error reaches the window (`desktop` FR-08). `expect` only for what the build guarantees (an embedded icon).
- **Official plugins only** (`tauri-plugin-*` of the Tauri organisation); a new crate is a Technical default. The dialog plugin replaces the page's `window.alert` and `window.confirm` with commands granted to no page: the web uses its own dialogs, never those two.
- **The page is remote:** whatever it sends a command is checked again in Rust (a count is a number, a URL stays on Selo Ops' origin); the capability names the origins, never a wildcard host.
- **What the app starts, it stops:** every child process is kept with its whole tree and stopped on quit, on a mode switch and on a restart; a server found running is never stopped.
- **Windows first:** the target is the host machine on Windows 11; code for another OS is not written until asked.
- User-facing strings (tray menu, tooltips, notifications, errors in the window): French. Identifiers and comments: English, comments for the why only.

## Testing

- `cargo test`: unit tests on the pure parts (the mode file read and written, the badge text, the URL a deep link maps to, the command line built for a mode), in the module they test (`#[cfg(test)] mod tests`).
- The native window, the tray, the autostart, the notifications and the deep link have no automated driver: checked by hand on the host, the scenarios listed in the blueprint's Tests, the result in the report.

## Local run

- Prerequisites, once: Rust (`rustup`, the `stable-x86_64-pc-windows-msvc` toolchain), Microsoft C++ Build Tools (« Desktop development with C++ »), WebView2 (shipped with Windows 11), Node 22 or later; then `npm ci` here, and `npm run build` in `api/` and `web/` for the « Build » mode.
- Dev: `npm run tauri dev` (the app rebuilt on each Rust change; it starts Selo Ops in its remembered mode).
- Installer: built on landing by the root's rebuild hook (`scripts/rebuild-dist.mjs`), versioned from the root `VERSION` as `MAJOR.MINOR.0` and copied to the root's `dist/`, where « Mettre à jour » finds it (`desktop` FR-10); a hand build, `npm run tauri build`, keeps `tauri.conf.json`'s `0.1.0`, so that every installer of `dist/` reads as newer: pass `-- --config "{\"version\":\"{M}.{m}.0\"}"` to match.
- Command line (`desktop` FR-09), on the installed app: `selo --restart` restarts what the app started (an API rebuilt by the root's rebuild hook is picked up), `selo --mode build` or `selo --mode dev` switches the mode. `selo` is the root's `bin/selo` (Git Bash) or `bin/selo.cmd` (cmd, PowerShell), on the user's `PATH` (add `bin/` once per machine); it calls `C:/Program Files/Selo Ops/selo-ops.exe` through `start`, so it returns at once and prints nothing, the app running or not (the exe called directly from Git Bash while the app is not running would hold the shell). Check the result on the mode's address (`http://127.0.0.1:3900/health` in « Build »).
- Ports (`desktop` BR-03): « Build » serves the API and the built web on **3900**, `BUILD_PORT` in `process.rs`, reserved for the app: outside every slot and demo range of `/selo-flow:run` (base + 10 per slot, the plugin's 20 slots: 3000 to 3291, 5173 to 5371), never used by `selo-run.mjs`, a demo or a test suite; a test of `process.rs` checks it against those ranges. **3901**, `PHONE_PORT`, is the phone's address whatever the mode (`desktop` BR-04): in « Build » the same API process listens on it too, on `127.0.0.1` and `[::1]` (its `PHONE_PORT` variable, `api/CLAUDE.md`), with the same built web; in « Dev » the dev web (Vite, `node_modules/vite/bin/vite.js` in `web/`), the window on http://localhost:3901, its `/api` on the dev API (`tsx watch` in `api/`) on **3902**, `DEV_API_PORT`. Both are reserved like 3900, checked by the same test, and neither goes through `selo-run.mjs` (no slot). « Build » needs `npm ci` in `api/`, « Dev » in `api/` and `web/`. The bridge's origins and the capability (`desktop` BR-01) name `http://127.0.0.1:3900` and `http://localhost:3901` alone. The tray menu, `selo --mode` and « Réglages » switch the mode, « Réglages » through `set_mode` (`desktop` FR-11), the page reading its mode from what serves it (`import.meta.env.DEV`). The Build API's data folder is the checkout's `api/.data/pglite`, locked while it runs, so the main checkout's dev API does not start meanwhile, nor in « Dev », whose dev API holds it too (`api/CLAUDE.md`); the other way round, a Build API that finds the folder held exits with code 75, and the window says so (`desktop` FR-08).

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

All commands run from this component's path. `build` is a debug build, no installer: fast enough for a stage's checks. The installer (`.msi`) is built by hand, `npm run tauri build`. No `serve`: `selo-run.mjs` never starts this component; the app starts Selo Ops itself (`desktop` FR-02).

## Structure

A Tauri 2 app whose window loads Selo Ops from its local address: it ships no UI of its own, so most UI changes need no rebuild.

```
package.json              the Tauri CLI only (`npm run tauri dev`, `npm run tauri build`)
src-tauri/
  Cargo.toml
  tauri.conf.json         the window, the bundle (msi), the plugins' settings, `withGlobalTauri`
  capabilities/           what the remote page may call: `set_badge` and `notify`, for Selo Ops' local addresses only (`desktop` BR-01)
  icons/                  the app's icons, the tray icon and its variant with a dot
  src/
    main.rs               entry point, calls lib::run
    lib.rs                builder: plugins, tray, window, commands
    {module}.rs           one module per layer: process, tray, bridge
```

The layers, in the order a stage implements them: `config` (`tauri.conf.json`, capability, icons), `process` (starting, watching and stopping what the app launches, the mode), `tray` (icon, menu, badge), `bridge` (the commands the page calls).

## Conventions

- **Rust stable**, edition 2021, `clippy` clean with `-D warnings`; no `unwrap()` or `expect()` on a path that can fail at run time (a missing Node, a port taken): the error reaches the window (`desktop` FR-08). `expect` only for what the build guarantees (an embedded icon).
- **Official plugins only** (`tauri-plugin-*` of the Tauri organisation); a new crate is a Technical default.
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
- Installer: `npm run tauri build` → `src-tauri/target/release/bundle/msi/`; installed once on the host, rebuilt only when the Rust or the config changes.

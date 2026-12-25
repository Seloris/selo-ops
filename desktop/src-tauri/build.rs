fn main() {
    // `desktop` BR-01: the app's commands are callable only where a capability grants them.
    tauri_build::try_build(
        tauri_build::Attributes::new().app_manifest(tauri_build::AppManifest::new().commands(&["set_badge", "notify", "install_update", "set_mode", "mic_blocked", "keep_awake", "pick_folder", "retry"])),
    )
    .expect("tauri build configuration");
}

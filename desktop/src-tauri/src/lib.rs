mod bridge;
mod process;
mod tray;

use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_deep_link::DeepLinkExt;

use process::Runner;

pub fn run() {
    let app = tauri::Builder::default()
        // `desktop` FR-07, FR-09: first, so that a second launch only brings the running app to the front, or hands it
        // its command.
        .plugin(tauri_plugin_single_instance::init(|app, args, _cwd| match bridge::cli_of(&args) {
            Some(cli) => bridge::run_cli(app, cli),
            None => tray::show_window(app),
        }))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .plugin(tauri_plugin_dialog::init())
        .manage(Runner::default())
        .manage(tray::FocusLost::default())
        .manage(bridge::Awake::start())
        .invoke_handler(tauri::generate_handler![bridge::set_badge, bridge::notify, bridge::install_update, bridge::set_mode, bridge::mic_blocked, bridge::keep_awake, bridge::pick_folder, process::retry])
        .setup(|app| {
            let handle = app.handle();
            // Built here rather than by the config, which sets no new-window handler: WebView2 then drops every
            // `target=_blank` link and `window.open` of the page (`desktop` FR-12).
            if let Some(config) = app.config().app.windows.iter().find(|window| window.label == "main").cloned() {
                tauri::WebviewWindowBuilder::from_config(handle, &config)?
                    .on_new_window(|url, _| bridge::new_window(url))
                    .on_permission_request(bridge::on_permission_request)
                    .build()?;
            }
            let mut settings = process::load_settings(handle);
            // `desktop` FR-04: the autostart turned on at the first launch only, then left to the person; never for a dev
            // build, whose exe would start at login and whose mark would keep the installed app from turning it on.
            if !cfg!(debug_assertions) && !settings.is_autostart_set {
                let _ = app.autolaunch().enable();
                settings.is_autostart_set = true;
                process::save_settings(handle, &settings);
            } else if !cfg!(debug_assertions) && app.autolaunch().is_enabled().unwrap_or(false) {
                // Written again at each start: an install that renamed or moved the exe would leave it pointing nowhere.
                let _ = app.autolaunch().enable();
            }
            // `desktop` FR-09: a first launch with `--mode` starts in that mode; `--restart` has nothing to restart yet.
            if let Some(bridge::Cli::Mode(mode)) = bridge::cli_of(&std::env::args_os().map(|arg| arg.to_string_lossy().into_owned()).collect::<Vec<_>>()) {
                settings.mode = mode;
                process::save_settings(handle, &settings);
            }
            tray::create(handle, settings.mode)?;
            #[cfg(debug_assertions)]
            app.deep_link().register_all()?;
            let links = handle.clone();
            app.deep_link().on_open_url(move |event| bridge::open_links(&links, &event.urls()));
            if let Ok(Some(links)) = app.deep_link().get_current() {
                bridge::open_links(handle, &links);
            }
            process::start(handle);
            Ok(())
        })
        // `desktop` FR-03: the close button hides the window; the app and what it started keep running.
        .on_window_event(|window, event| match event {
            WindowEvent::CloseRequested { api, .. } => {
                api.prevent_close();
                let _ = window.hide();
            }
            WindowEvent::Focused(is_focused) => window.state::<tray::FocusLost>().set(*is_focused),
            _ => {}
        })
        .build(tauri::generate_context!())
        .expect("the app's configuration");
    app.run(|app, event| {
        if let RunEvent::Exit = event {
            app.state::<Runner>().stop_on_quit();
        }
    });
}

mod bridge;
mod process;
mod tray;

use tauri::{Manager, RunEvent, WindowEvent};
use tauri_plugin_autostart::{MacosLauncher, ManagerExt};
use tauri_plugin_deep_link::DeepLinkExt;

use process::Runner;

pub fn run() {
    let app = tauri::Builder::default()
        // `desktop` FR-07: first, so that a second launch only brings the running app to the front.
        .plugin(tauri_plugin_single_instance::init(|app, _args, _cwd| tray::show_window(app)))
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_autostart::init(MacosLauncher::LaunchAgent, None))
        .manage(Runner::default())
        .manage(tray::FocusLost::default())
        .invoke_handler(tauri::generate_handler![bridge::set_badge, bridge::notify, process::retry])
        .setup(|app| {
            let handle = app.handle();
            let mut settings = process::load_settings(handle);
            // `desktop` FR-04: the autostart turned on at the first launch only, then left to the person; never for a dev
            // build, whose exe would start at login and whose mark would keep the installed app from turning it on.
            if !cfg!(debug_assertions) && !settings.is_autostart_set {
                let _ = app.autolaunch().enable();
                settings.is_autostart_set = true;
                process::save_settings(handle, &settings);
            }
            tray::create(handle, settings.mode)?;
            if let Some(window) = app.get_webview_window("main") {
                app.state::<Runner>().set_local(window.url()?);
            }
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

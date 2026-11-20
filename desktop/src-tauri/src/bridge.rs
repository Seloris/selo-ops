use tauri::{AppHandle, Manager, Url, Webview};
use tauri_winrt_notification::Toast;

use crate::process::{self, Mode, Runner};
use crate::tray::{self, Look};

// `desktop` BR-01: Selo Ops' own local addresses, the capability's too.
const ORIGINS: [&str; 3] = ["http://127.0.0.1:3000", "http://localhost:3000", "http://localhost:5173"];
const TITLE_MAX: usize = 200;
const BODY_MAX: usize = 500;

// The capability already limits the callers; the page is remote, so its origin is checked again here.
fn caller_origin(webview: &Webview) -> Result<String, String> {
    let origin = webview.url().map_err(|error| error.to_string())?.origin().ascii_serialization();
    if ORIGINS.contains(&origin.as_str()) {
        Ok(origin)
    } else {
        Err("not Selo Ops".into())
    }
}

// A page of Selo Ops: a path of its origin, never another host.
pub fn session_path(url: &str) -> Option<&str> {
    (url.starts_with('/') && !url.starts_with("//") && !url.contains('\\')).then_some(url)
}

// `desktop` FR-07: `selo://{path}` opens `{path}` of Selo Ops.
pub fn deep_link_path(link: &str) -> Option<String> {
    let rest = link.get(..7).filter(|scheme| scheme.eq_ignore_ascii_case("selo://")).map(|_| &link[7..])?;
    let path = format!("/{}", rest.trim_start_matches('/'));
    session_path(&path).map(str::to_string)
}

fn cut(text: &str, max: usize) -> String {
    if text.chars().count() <= max {
        text.to_string()
    } else {
        format!("{}…", text.chars().take(max).collect::<String>())
    }
}

// `desktop` FR-05: the count and the look the page computed (app FR-24); an unknown look is refused while parsing, an
// absent one (a page built before the looks, app FR-22) keeps the icons as they are.
#[tauri::command]
pub fn set_badge(app: AppHandle, webview: Webview, count: u32, look: Option<Look>) -> Result<(), String> {
    caller_origin(&webview)?;
    tray::set_state(&app, count, look);
    Ok(())
}

// `desktop` FR-06: a Windows notification; a click shows the window on the session's detail.
#[tauri::command]
pub fn notify(app: AppHandle, webview: Webview, title: String, body: String, url: String) -> Result<(), String> {
    caller_origin(&webview)?;
    let path = session_path(&url).ok_or("not a page of Selo Ops")?.to_string();
    // An installed app is known to Windows by its identifier; a dev build borrows PowerShell's, so that its toasts show.
    let app_id = if cfg!(debug_assertions) { Toast::POWERSHELL_APP_ID.to_string() } else { app.config().identifier.clone() };
    let handle = app.clone();
    Toast::new(&app_id)
        .title(&cut(&title, TITLE_MAX))
        .text1(&cut(&body, BODY_MAX))
        .on_activated(move |_| {
            tray::show_window(&handle);
            handle.state::<Runner>().open_path(&handle, &path);
            Ok(())
        })
        .show()
        .map_err(|error| error.to_string())
}

// `desktop` FR-07: the links the system hands the app, at its start or to the running one.
pub fn open_links(app: &AppHandle, links: &[Url]) {
    if let Some(path) = links.iter().find_map(|link| deep_link_path(link.as_str())) {
        tray::show_window(app);
        app.state::<Runner>().open_path(app, &path);
    }
}

// `desktop` FR-09: what a launch of the app's exe asks of the app.
#[derive(Debug, PartialEq, Eq)]
pub enum Cli {
    Restart,
    Mode(Mode),
}

pub fn cli_of(args: &[String]) -> Option<Cli> {
    match args.iter().skip(1).map(String::as_str).collect::<Vec<_>>().as_slice() {
        ["--restart"] => Some(Cli::Restart),
        ["--mode", "build"] => Some(Cli::Mode(Mode::Build)),
        ["--mode", "dev"] => Some(Cli::Mode(Mode::Dev)),
        _ => None,
    }
}

// The running app does it without coming to the front, so that a script or an agent can drive it.
pub fn run_cli(app: &AppHandle, cli: Cli) {
    match cli {
        Cli::Restart => process::start(app),
        Cli::Mode(mode) => tray::switch_mode(app, mode),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_deep_link_maps_to_its_path_of_selo_ops() {
        assert_eq!(deep_link_path("selo://projects").as_deref(), Some("/projects"));
        assert_eq!(deep_link_path("selo:///?session=abc").as_deref(), Some("/?session=abc"));
        assert_eq!(deep_link_path("SELO://help").as_deref(), Some("/help"));
        assert_eq!(deep_link_path("selo://").as_deref(), Some("/"));
        assert_eq!(deep_link_path("https://example.com/"), None);
        assert_eq!(deep_link_path("selo://a\\b"), None);
    }

    #[test]
    fn only_a_path_of_selo_ops_is_opened_from_a_notification() {
        assert_eq!(session_path("/?session=abc"), Some("/?session=abc"));
        assert_eq!(session_path("//evil.example/x"), None);
        assert_eq!(session_path("https://evil.example/"), None);
    }

    #[test]
    fn the_command_line_reads_restart_and_the_two_modes_only() {
        let cli = |args: &[&str]| cli_of(&args.iter().map(|arg| arg.to_string()).collect::<Vec<_>>());
        assert_eq!(cli(&["selo-ops.exe", "--restart"]), Some(Cli::Restart));
        assert_eq!(cli(&["selo-ops.exe", "--mode", "dev"]), Some(Cli::Mode(Mode::Dev)));
        assert_eq!(cli(&["selo-ops.exe", "--mode", "build"]), Some(Cli::Mode(Mode::Build)));
        assert_eq!(cli(&["selo-ops.exe"]), None);
        assert_eq!(cli(&["selo-ops.exe", "--mode", "prod"]), None);
        assert_eq!(cli(&["selo-ops.exe", "selo://projects"]), None);
    }

    #[test]
    fn the_look_reads_the_four_looks_of_the_page_only() {
        let look = |text: &str| serde_json::from_str::<Look>(text).ok();
        assert_eq!(look("\"question\""), Some(Look::Question));
        assert_eq!(look("\"working\""), Some(Look::Working));
        assert_eq!(look("\"done\""), Some(Look::Done));
        assert_eq!(look("\"idle\""), Some(Look::Idle));
        assert_eq!(look("\"busy\""), None);
        assert_eq!(look("\"Idle\""), None);
    }

    #[test]
    fn a_page_without_the_look_still_sets_the_badge_and_an_unknown_look_is_refused() {
        #[derive(serde::Deserialize)]
        struct Args {
            #[allow(dead_code)]
            count: u32,
            look: Option<Look>,
        }
        let args = |text: &str| serde_json::from_str::<Args>(text).map(|args| args.look);
        assert_eq!(args(r#"{"count":1}"#).ok(), Some(None));
        assert_eq!(args(r#"{"count":1,"look":"done"}"#).ok(), Some(Some(Look::Done)));
        assert!(args(r#"{"count":1,"look":"busy"}"#).is_err());
    }

    #[test]
    fn a_long_text_is_cut_with_an_ellipsis() {
        assert_eq!(cut("abc", 3), "abc");
        assert_eq!(cut("abcd", 3), "abc…");
    }
}

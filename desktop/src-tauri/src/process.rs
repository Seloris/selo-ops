use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdout, Command, Stdio};
use std::sync::mpsc::{self, Receiver};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager, Url};

// shortcut: the checkout is the one `npm run tauri build` ran in, compiled in; a setting once another path is needed.
pub const CHECKOUT: &str = concat!(env!("CARGO_MANIFEST_DIR"), "/../..");
const SETTINGS_FILE: &str = "desktop.json";
// The start page, where a failure shows, at the address WebView2 serves the app's own files on Windows: the window's
// URL read at setup is still about:blank in a release build.
const START_PAGE: &str = "http://tauri.localhost/index.html";
// `desktop` BR-03: « Build »'s own port, outside every dev slot and demo range (base + 10 per slot), never 3000, the
// API's dev port of slot 0.
const BUILD_PORT: u16 = 3900;
// « Dev » runs this checkout's slot 0, the bridge's origin (BR-01).
const WEB_PORT: u16 = 5173;
// The API's exit code when another API holds its data folder (api `DATA_FOLDER_HELD_EXIT`, `desktop` BR-03).
const DATA_FOLDER_HELD_EXIT: i32 = 75;
const READY_TIMEOUT: Duration = Duration::from_secs(30);
const POLL: Duration = Duration::from_millis(500);
// No console window for Node and the tools the app runs.
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

// `desktop` FR-02: « Build » serves the built interface from the API on one address; « Dev » runs the dev servers.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    #[default]
    Build,
    Dev,
}

impl Mode {
    fn port(self) -> u16 {
        match self {
            Mode::Build => BUILD_PORT,
            Mode::Dev => WEB_PORT,
        }
    }

    // The API listens on 127.0.0.1 alone, Vite on `localhost` (::1 first): `localhost` in « Build » would reach whatever
    // holds [::1] on that port, another project's dev server.
    fn host(self) -> &'static str {
        match self {
            Mode::Build => "127.0.0.1",
            Mode::Dev => "localhost",
        }
    }

    pub fn url(self) -> String {
        format!("http://{}:{}", self.host(), self.port())
    }
}

// The app's own settings, in its config folder: the mode, and whether the first launch turned the autostart on (FR-04).
#[derive(Serialize, Deserialize, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Settings {
    #[serde(default)]
    pub mode: Mode,
    #[serde(default)]
    pub is_autostart_set: bool,
}

// A missing or unreadable file gives the defaults: « Build », the autostart not set yet.
pub fn read_settings(path: &Path) -> Settings {
    std::fs::read_to_string(path).ok().and_then(|text| serde_json::from_str(&text).ok()).unwrap_or_default()
}

pub fn write_settings(path: &Path, settings: &Settings) -> std::io::Result<()> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir)?;
    }
    std::fs::write(path, serde_json::to_string_pretty(settings).map_err(std::io::Error::other)?)
}

pub fn settings_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|dir| dir.join(SETTINGS_FILE))
}

pub fn load_settings(app: &AppHandle) -> Settings {
    settings_path(app).map(|path| read_settings(&path)).unwrap_or_default()
}

pub fn save_settings(app: &AppHandle, settings: &Settings) {
    if let Some(path) = settings_path(app) {
        if let Err(error) = write_settings(&path, settings) {
            eprintln!("settings not saved: {error}");
        }
    }
}

// What a mode runs: the program, its arguments, its folder, its environment.
#[derive(Debug, PartialEq, Eq)]
pub struct Launch {
    pub program: &'static str,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub env: Vec<(&'static str, String)>,
}

// `exe`, the app's own program: the API started in « Build » runs it to have the app restart the API (`app` FR-29).
pub fn launch_of(mode: Mode, checkout: &Path, exe: Option<&Path>) -> Launch {
    match mode {
        Mode::Build => Launch {
            program: "node",
            args: vec!["dist/server.js".into()],
            cwd: checkout.join("api"),
            env: [("PORT", BUILD_PORT.to_string()), ("WEB_DIST_DIR", checkout.join("web").join("dist").display().to_string())]
                .into_iter()
                .chain(exe.map(|exe| ("SELO_DESKTOP_EXE", exe.display().to_string())))
                .collect(),
        },
        // `web` and the API it needs, on this checkout's slot.
        Mode::Dev => Launch { program: "node", args: vec!["selo-run.mjs".into(), "web".into()], cwd: checkout.to_path_buf(), env: vec![] },
    }
}

// FR-08: the reason of a start that ended early, from its exit code.
fn exit_reason(code: Option<i32>) -> String {
    match code {
        Some(DATA_FOLDER_HELD_EXIT) => {
            "Les données de Selo Ops sont prises par une autre API de ce dossier (un serveur de dev) : arrête-la ou passe en « Dev », puis réessaie.".into()
        }
        _ => format!("Selo Ops s'est arrêté au démarrage (code {}).", code.map_or_else(|| "?".into(), |code| code.to_string())),
    }
}

fn connect(mode: Mode) -> Option<TcpStream> {
    (mode.host(), mode.port()).to_socket_addrs().ok()?.find_map(|addr| TcpStream::connect_timeout(&addr, Duration::from_secs(1)).ok())
}

// Selo Ops' own page, not any server on the port: a dev API without the interface, another project's.
pub fn is_selo_ops_page(response: &[u8]) -> bool {
    let text = String::from_utf8_lossy(response);
    (text.starts_with("HTTP/1.1 200") || text.starts_with("HTTP/1.0 200")) && text.contains("<title>Selo Ops</title>")
}

fn is_selo_ops(mode: Mode) -> bool {
    let port = mode.port();
    let Some(mut stream) = connect(mode) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let request = format!("GET / HTTP/1.1\r\nHost: localhost:{port}\r\nAccept: text/html\r\nConnection: close\r\n\r\n");
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut response = Vec::new();
    // A timeout keeps what was read.
    let _ = stream.take(64 * 1024).read_to_end(&mut response);
    is_selo_ops_page(&response)
}

// The web's address the run printed once up: `SELO_RUN {json}`.
pub fn web_url_of(run_json: &str) -> Option<String> {
    let run: serde_json::Value = serde_json::from_str(run_json).ok()?;
    run["components"].as_array()?.iter().find(|c| c["name"] == "web")?["url"].as_str().map(str::to_string)
}

fn read_run_line(stdout: ChildStdout) -> Receiver<String> {
    let (sender, receiver) = mpsc::channel();
    std::thread::spawn(move || {
        // Read to the end: a full pipe would block the run.
        for line in BufReader::new(stdout).lines().map_while(Result::ok) {
            if let Some(json) = line.strip_prefix("SELO_RUN ") {
                let _ = sender.send(json.to_string());
            }
        }
    });
    receiver
}

fn command(program: &str, args: &[String], cwd: &Path) -> Command {
    let mut command = Command::new(program);
    command.args(args).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(CREATE_NO_WINDOW);
    command
}

// The whole tree: Node's children (tsx, vite, the run's servers) go with it; a run's reused servers are not its children.
// An ended child is only reaped: its pid may belong to another process by now.
fn kill_tree(child: &mut Child) {
    if matches!(child.try_wait(), Ok(None)) {
        let _ = command("taskkill", &["/T".into(), "/F".into(), "/PID".into(), child.id().to_string()], Path::new(".")).status();
    }
    let _ = child.wait();
}

fn start_mode(mode: Mode, checkout: &Path) -> Result<Option<Child>, String> {
    // A mode whose address already serves Selo Ops is reused, nothing started (FR-02).
    if is_selo_ops(mode) {
        return Ok(None);
    }
    if mode == Mode::Build && (!checkout.join("api/dist/server.js").exists() || !checkout.join("web/dist/index.html").exists()) {
        return Err(format!("L'interface n'est pas construite : lance « npm run build » dans api/ et dans web/ ({}), puis réessaie.", checkout.display()));
    }
    if connect(mode).is_some() {
        return Err(format!("Le port {} est pris par un autre programme : libère-le, puis réessaie.", mode.port()));
    }
    let launch = launch_of(mode, checkout, std::env::current_exe().ok().as_deref());
    let mut command = command(launch.program, &launch.args, &launch.cwd);
    if mode == Mode::Dev {
        command.stdout(Stdio::piped());
    }
    let mut child = command.envs(launch.env).spawn().map_err(|error| match error.kind() {
        std::io::ErrorKind::NotFound => "Node.js est introuvable : installe Node 22 ou plus récent, puis réessaie.".to_string(),
        _ => format!("Impossible de lancer Selo Ops : {error}"),
    })?;
    let run_line = child.stdout.take().map(read_run_line);
    let until = Instant::now() + READY_TIMEOUT;
    loop {
        if is_selo_ops(mode) {
            return Ok(Some(child));
        }
        // The run reuses the slot this checkout had last: its servers then sit on other ports than the bridge's (BR-01).
        if let Some(url) = run_line.as_ref().and_then(|line| line.try_recv().ok()).and_then(|json| web_url_of(&json)).filter(|url| *url != mode.url()) {
            kill_tree(&mut child);
            return Err(format!(
                "Le mode Dev a démarré sur {url} et non sur {} : selo-run a repris le dernier slot de ce dossier, que l'app ne suit pas. Passe en « Build » (menu Mode).",
                mode.url()
            ));
        }
        if let Ok(Some(status)) = child.try_wait() {
            kill_tree(&mut child);
            return Err(exit_reason(status.code()));
        }
        if Instant::now() > until {
            kill_tree(&mut child);
            return Err(format!("Selo Ops ne répond pas sur {} après 30 s.", mode.url()));
        }
        std::thread::sleep(POLL);
    }
}

#[derive(Default)]
struct State {
    // What this app started, never a server it found running.
    child: Option<Child>,
    // Selo Ops' address once up.
    base: Option<String>,
    // A page a deep link or a notification asked for before Selo Ops was up.
    pending: Option<String>,
}

#[derive(Default)]
pub struct Runner {
    state: Mutex<State>,
    // One start at a time: a restart or a mode switch asked meanwhile waits for it.
    starting: Mutex<()>,
}

impl Runner {
    // Stops what the app started (FR-04): on quit, on a mode switch, on a restart.
    pub fn stop(&self) {
        // Taken under the lock, stopped after it: a deep link meanwhile must not wait for taskkill.
        let child = {
            let Ok(mut state) = self.state.lock() else { return };
            state.base = None;
            state.child.take()
        };
        if let Some(mut child) = child {
            kill_tree(&mut child);
        }
    }

    // On quit: a start under way is awaited first, so that what it starts is stopped too.
    pub fn stop_on_quit(&self) {
        let _one_at_a_time = self.starting.lock();
        self.stop();
    }

    // Opens a page of Selo Ops in the window, or keeps it for when Selo Ops is up.
    pub fn open_path(&self, app: &AppHandle, path: &str) {
        let base = {
            let Ok(mut state) = self.state.lock() else { return };
            if state.base.is_none() {
                state.pending = Some(path.to_string());
            }
            state.base.clone()
        };
        if let Some(base) = base {
            navigate(app, &format!("{base}{path}"));
        }
    }
}

fn navigate(app: &AppHandle, url: &str) {
    if let (Some(window), Ok(url)) = (app.get_webview_window("main"), Url::parse(url)) {
        let _ = window.navigate(url);
    }
}

fn show_local(app: &AppHandle, reason: &str) {
    let (Some(window), Ok(mut url)) = (app.get_webview_window("main"), Url::parse(START_PAGE)) else { return };
    url.set_fragment(if reason.is_empty() { None } else { Some(reason) });
    let _ = window.navigate(url);
}

// Starts Selo Ops in the remembered mode, after stopping what the app started; in the background, the window showing the
// start page until it is up, then Selo Ops, or the failure with « Réessayer » (FR-02, FR-08).
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        let runner = app.state::<Runner>();
        let Ok(_one_at_a_time) = runner.starting.lock() else { return };
        runner.stop();
        show_local(&app, "");
        let mode = load_settings(&app).mode;
        match start_mode(mode, Path::new(CHECKOUT)) {
            Ok(child) => {
                let path = {
                    let Ok(mut state) = runner.state.lock() else { return };
                    state.child = child;
                    state.base = Some(mode.url());
                    state.pending.take().unwrap_or_else(|| "/".into())
                };
                navigate(&app, &format!("{}{path}", mode.url()));
            }
            Err(reason) => show_local(&app, &reason),
        }
    });
}

// « Réessayer » on the start page (FR-08).
#[tauri::command]
pub fn retry(app: AppHandle) {
    start(&app);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_missing_or_broken_settings_file_gives_build_and_no_autostart_yet() {
        let dir = std::env::temp_dir().join(format!("selo-ops-desktop-test-{}", std::process::id()));
        let path = dir.join("missing").join(SETTINGS_FILE);
        assert_eq!(read_settings(&path), Settings::default());
        std::fs::create_dir_all(&dir).unwrap();
        let broken = dir.join("broken.json");
        std::fs::write(&broken, "{ not json").unwrap();
        assert_eq!(read_settings(&broken).mode, Mode::Build);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_settings_are_read_back_as_written() {
        let dir = std::env::temp_dir().join(format!("selo-ops-desktop-test-rw-{}", std::process::id()));
        let path = dir.join("nested").join(SETTINGS_FILE);
        let settings = Settings { mode: Mode::Dev, is_autostart_set: true };
        write_settings(&path, &settings).unwrap();
        assert_eq!(read_settings(&path), settings);
        assert!(std::fs::read_to_string(&path).unwrap().contains("\"mode\": \"dev\""));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn build_runs_the_api_with_the_built_interface_and_dev_runs_the_dev_servers() {
        let checkout = Path::new("C:/code/selo-ops");
        let exe = Path::new("C:/Program Files/Selo Ops/selo-ops.exe");
        let build = launch_of(Mode::Build, checkout, Some(exe));
        assert_eq!((build.program, build.args.clone(), build.cwd.clone()), ("node", vec!["dist/server.js".to_string()], checkout.join("api")));
        assert!(build.env.contains(&("PORT", "3900".into())));
        assert!(build.env.contains(&("WEB_DIST_DIR", checkout.join("web").join("dist").display().to_string())));
        assert!(build.env.contains(&("SELO_DESKTOP_EXE", exe.display().to_string())));
        assert!(!launch_of(Mode::Build, checkout, None).env.iter().any(|(name, _)| *name == "SELO_DESKTOP_EXE"));
        let dev = launch_of(Mode::Dev, checkout, Some(exe));
        assert!(dev.env.is_empty());
        assert_eq!((dev.args, dev.cwd), (vec!["selo-run.mjs".to_string(), "web".to_string()], checkout.to_path_buf()));
        assert_eq!((Mode::Build.url(), Mode::Dev.url()), ("http://127.0.0.1:3900".to_string(), "http://localhost:5173".to_string()));
    }

    #[test]
    fn a_data_folder_held_elsewhere_gives_its_reason_and_any_other_exit_its_code() {
        assert!(exit_reason(Some(75)).contains("prises par une autre API"));
        assert_eq!(exit_reason(Some(1)), "Selo Ops s'est arrêté au démarrage (code 1).");
        assert_eq!(exit_reason(None), "Selo Ops s'est arrêté au démarrage (code ?).");
    }

    #[test]
    fn the_build_port_is_outside_every_slot_and_demo_range() {
        // shortcut: the selo plugin's MAX_SLOTS (scripts/slots.mjs) copied here; raise it along with the plugin's.
        const MAX_SLOTS: u16 = 20;
        for base in [3000, 3101, 5173, 5181] {
            assert!((0..MAX_SLOTS).all(|slot| base + 10 * slot != BUILD_PORT), "a slot of {base} reaches it");
        }
    }

    #[test]
    fn only_selo_ops_own_page_counts_as_selo_ops() {
        assert!(is_selo_ops_page(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n<!doctype html><head><title>Selo Ops</title>"));
        assert!(!is_selo_ops_page(b"HTTP/1.1 404 Not Found\r\n\r\nCannot GET /"));
        assert!(!is_selo_ops_page(b"HTTP/1.1 200 OK\r\n\r\n<title>Another app</title>"));
    }

    #[test]
    fn the_run_line_gives_the_web_address() {
        let line = r#"{"slot":1,"mode":"dev","root":"C:/x","components":[{"name":"api","url":"http://localhost:3010"},{"name":"web","url":"http://localhost:5183"}]}"#;
        assert_eq!(web_url_of(line).as_deref(), Some("http://localhost:5183"));
        assert_eq!(web_url_of("not json"), None);
    }
}

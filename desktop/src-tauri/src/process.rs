use std::io::{Read, Write};
use std::net::{TcpStream, ToSocketAddrs};
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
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
// `desktop` BR-04: the phone's address, whatever the mode: the built interface in « Build », the dev front in « Dev »,
// whose dev API has the other; both outside every dev slot and demo range, as BUILD_PORT.
const PHONE_PORT: u16 = 3901;
const DEV_API_PORT: u16 = 3902;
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
            Mode::Dev => PHONE_PORT,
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

// One server a mode runs: the program, its arguments, its folder, its environment, and the address it answers on.
#[derive(Debug, PartialEq, Eq)]
pub struct Launch {
    pub program: &'static str,
    pub args: Vec<String>,
    pub cwd: PathBuf,
    pub env: Vec<(&'static str, String)>,
    pub host: &'static str,
    pub port: u16,
    // `desktop` BR-04: a second port the same server listens on, for the phone, on `localhost`'s two addresses.
    pub phone_port: Option<u16>,
    // Answers with Selo Ops' page at `/`; else an API alone, which answers `/health`.
    pub is_page: bool,
}

// `desktop` FR-02, BR-04: « Build » is one server, the API with the built interface, on its port and on the phone's;
// « Dev » the dev API, then the dev front on the phone's port, its `/api` on that API. Node runs the tools'
// own scripts: `npm` is a `.cmd`, which `Command` does not find by its bare name. `exe`, the app's own program: the API
// started in « Build » runs it to have the app restart the API (`app` FR-29).
pub fn launches_of(mode: Mode, checkout: &Path, exe: Option<&Path>) -> Vec<Launch> {
    match mode {
        Mode::Build => vec![Launch {
            program: "node",
            args: vec!["dist/server.js".into()],
            cwd: checkout.join("api"),
            env: [
                ("PORT", BUILD_PORT.to_string()),
                ("PHONE_PORT", PHONE_PORT.to_string()),
                ("WEB_DIST_DIR", checkout.join("web").join("dist").display().to_string()),
            ]
            .into_iter()
            .chain(exe.map(|exe| ("SELO_DESKTOP_EXE", exe.display().to_string())))
            .collect(),
            host: "127.0.0.1",
            port: BUILD_PORT,
            phone_port: Some(PHONE_PORT),
            is_page: true,
        }],
        Mode::Dev => vec![
            Launch {
                program: "node",
                args: vec!["node_modules/tsx/dist/cli.mjs".into(), "watch".into(), "src/server.ts".into()],
                cwd: checkout.join("api"),
                env: vec![("PORT", DEV_API_PORT.to_string())],
                host: "127.0.0.1",
                port: DEV_API_PORT,
                phone_port: None,
                is_page: false,
            },
            Launch {
                program: "node",
                args: vec!["node_modules/vite/bin/vite.js".into()],
                cwd: checkout.join("web"),
                env: vec![("PORT", PHONE_PORT.to_string()), ("API_URL", format!("http://127.0.0.1:{DEV_API_PORT}"))],
                host: "localhost",
                port: PHONE_PORT,
                phone_port: None,
                is_page: true,
            },
        ],
    }
}

// FR-08: the port of a server to start that another program holds, the phone's on either of `localhost`'s addresses.
fn taken_port(launch: &Launch) -> Option<u16> {
    let phone = launch.phone_port.map(|port| ("localhost", port));
    [(launch.host, launch.port)].into_iter().chain(phone).find(|(host, port)| connect(host, *port).is_some()).map(|(_, port)| port)
}

// FR-08: the reason of a start that ended early, from its exit code.
fn exit_reason(code: Option<i32>) -> String {
    match code {
        Some(DATA_FOLDER_HELD_EXIT) => {
            "Les données de Selo Ops sont prises par une autre API de ce dossier (un serveur de dev, npm run app) : arrête-la, puis réessaie.".into()
        }
        _ => format!("Selo Ops s'est arrêté au démarrage (code {}).", code.map_or_else(|| "?".into(), |code| code.to_string())),
    }
}

fn connect(host: &str, port: u16) -> Option<TcpStream> {
    (host, port).to_socket_addrs().ok()?.find_map(|addr| TcpStream::connect_timeout(&addr, Duration::from_secs(1)).ok())
}

fn is_ok(response: &[u8]) -> bool {
    response.starts_with(b"HTTP/1.1 200") || response.starts_with(b"HTTP/1.0 200")
}

// Selo Ops' own page, not any server on the port: a dev API without the interface, another project's.
pub fn is_selo_ops_page(response: &[u8]) -> bool {
    is_ok(response) && String::from_utf8_lossy(response).contains("<title>Selo Ops</title>")
}

// FR-02: a server of the mode already answering as Selo Ops, its page, or its API alone.
fn is_serving(launch: &Launch) -> bool {
    let Some(mut stream) = connect(launch.host, launch.port) else { return false };
    let _ = stream.set_read_timeout(Some(Duration::from_secs(2)));
    let path = if launch.is_page { "/" } else { "/health" };
    let request = format!("GET {path} HTTP/1.1\r\nHost: localhost:{}\r\nAccept: text/html\r\nConnection: close\r\n\r\n", launch.port);
    if stream.write_all(request.as_bytes()).is_err() {
        return false;
    }
    let mut response = Vec::new();
    // A timeout keeps what was read.
    let _ = stream.take(64 * 1024).read_to_end(&mut response);
    if launch.is_page {
        is_selo_ops_page(&response)
    } else {
        is_ok(&response)
    }
}

fn command(program: &str, args: &[String], cwd: &Path) -> Command {
    let mut command = Command::new(program);
    command.args(args).current_dir(cwd).stdin(Stdio::null()).stdout(Stdio::null()).stderr(Stdio::null()).creation_flags(CREATE_NO_WINDOW);
    command
}

// The whole tree: Node's children (tsx's server, vite's workers) go with it.
// An ended child is only reaped: its pid may belong to another process by now.
fn kill_tree(child: &mut Child) {
    if matches!(child.try_wait(), Ok(None)) {
        let _ = command("taskkill", &["/T".into(), "/F".into(), "/PID".into(), child.id().to_string()], Path::new(".")).status();
    }
    let _ = child.wait();
}

// FR-08: `tsx watch` outlives the dev API it runs, so a dev API that exits at start (its data held, code 75) is seen only
// as an API that never answers.
fn timeout_reason(launch: &Launch) -> String {
    let address = format!("http://{}:{}", launch.host, launch.port);
    if launch.is_page {
        format!("Selo Ops ne répond pas sur {address} après 30 s.")
    } else {
        format!("L'API de dev ne répond pas sur {address} après 30 s : ses données sont peut-être prises par une autre API de ce dossier (un serveur de dev, npm run app) : arrête-la, puis réessaie.")
    }
}

fn kill_all(children: &mut [Child]) {
    children.iter_mut().for_each(kill_tree);
}

fn start_mode(mode: Mode, checkout: &Path) -> Result<Vec<Child>, String> {
    if mode == Mode::Build && (!checkout.join("api/dist/server.js").exists() || !checkout.join("web/dist/index.html").exists()) {
        return Err(format!("L'interface n'est pas construite : lance « npm run build » dans api/ et dans web/ ({}), puis réessaie.", checkout.display()));
    }
    let launches = launches_of(mode, checkout, std::env::current_exe().ok().as_deref());
    if let Some(launch) = launches.iter().find(|launch| !launch.cwd.join(&launch.args[0]).exists()) {
        let folder = launch.cwd.file_name().map_or_else(String::new, |name| name.to_string_lossy().into_owned());
        return Err(format!("Les dépendances de {folder}/ ne sont pas installées : lance « npm ci » dans {folder}/ ({}), puis réessaie.", checkout.display()));
    }
    // A server that already answers is reused, nothing started (FR-02); another program on a port fails before any start.
    let to_start: Vec<&Launch> = launches.iter().filter(|launch| !is_serving(launch)).collect();
    if let Some(port) = to_start.iter().find_map(|launch| taken_port(launch)) {
        return Err(format!("Le port {port} est pris par un autre programme : libère-le, puis réessaie."));
    }
    let mut children = Vec::new();
    for launch in to_start {
        match command(launch.program, &launch.args, &launch.cwd).envs(launch.env.clone()).spawn() {
            Ok(child) => children.push(child),
            Err(error) => {
                kill_all(&mut children);
                return Err(match error.kind() {
                    std::io::ErrorKind::NotFound => "Node.js est introuvable : installe Node 22 ou plus récent, puis réessaie.".to_string(),
                    _ => format!("Impossible de lancer Selo Ops : {error}"),
                });
            }
        }
    }
    let until = Instant::now() + READY_TIMEOUT;
    loop {
        let Some(waiting) = launches.iter().find(|launch| !is_serving(launch)) else { return Ok(children) };
        if let Some(status) = children.iter_mut().find_map(|child| child.try_wait().ok().flatten()) {
            kill_all(&mut children);
            return Err(exit_reason(status.code()));
        }
        if Instant::now() > until {
            kill_all(&mut children);
            return Err(timeout_reason(waiting));
        }
        std::thread::sleep(POLL);
    }
}

#[derive(Default)]
struct State {
    // What this app started, never a server it found running.
    children: Vec<Child>,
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
        let mut children = {
            let Ok(mut state) = self.state.lock() else { return };
            state.base = None;
            std::mem::take(&mut state.children)
        };
        kill_all(&mut children);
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
            Ok(children) => {
                let path = {
                    let Ok(mut state) = runner.state.lock() else { return };
                    state.children = children;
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
    use std::net::TcpListener;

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
    fn build_runs_the_api_alone_with_the_built_interface_on_both_ports_and_dev_the_dev_front_on_the_phone_s() {
        let checkout = Path::new("C:/code/selo-ops");
        let exe = Path::new("C:/Program Files/Selo Ops/selo-ops.exe");
        let [build] = <[Launch; 1]>::try_from(launches_of(Mode::Build, checkout, Some(exe))).unwrap();
        assert_eq!((build.program, build.args.clone(), build.cwd.clone()), ("node", vec!["dist/server.js".to_string()], checkout.join("api")));
        assert!(build.env.contains(&("PORT", "3900".into())));
        assert!(build.env.contains(&("PHONE_PORT", "3901".into())));
        assert_eq!((build.host, build.port, build.phone_port, build.is_page), ("127.0.0.1", 3900, Some(3901), true));
        assert!(build.env.contains(&("WEB_DIST_DIR", checkout.join("web").join("dist").display().to_string())));
        assert!(build.env.contains(&("SELO_DESKTOP_EXE", exe.display().to_string())));
        assert!(!launches_of(Mode::Build, checkout, None)[0].env.iter().any(|(name, _)| *name == "SELO_DESKTOP_EXE"));
        let [dev, dev_web] = <[Launch; 2]>::try_from(launches_of(Mode::Dev, checkout, Some(exe))).unwrap();
        assert_eq!((dev.args.clone(), dev.cwd.clone(), dev.env.clone()), (
            vec!["node_modules/tsx/dist/cli.mjs".to_string(), "watch".into(), "src/server.ts".into()],
            checkout.join("api"),
            vec![("PORT", "3902".to_string())]
        ));
        assert!(!dev.is_page);
        assert_eq!((dev_web.args.clone(), dev_web.cwd.clone(), dev_web.port), (vec!["node_modules/vite/bin/vite.js".to_string()], checkout.join("web"), 3901));
        assert_eq!(dev_web.env, vec![("PORT", "3901".to_string()), ("API_URL", "http://127.0.0.1:3902".to_string())]);
        assert_eq!((dev.phone_port, dev_web.phone_port), (None, None));
        assert_eq!((Mode::Build.url(), Mode::Dev.url()), ("http://127.0.0.1:3900".to_string(), "http://localhost:3901".to_string()));
    }

    #[test]
    fn a_data_folder_held_elsewhere_gives_its_reason_and_any_other_exit_its_code() {
        assert!(exit_reason(Some(75)).contains("prises par une autre API"));
        assert_eq!(exit_reason(Some(1)), "Selo Ops s'est arrêté au démarrage (code 1).");
        assert_eq!(exit_reason(None), "Selo Ops s'est arrêté au démarrage (code ?).");
        let [build] = <[Launch; 1]>::try_from(launches_of(Mode::Build, Path::new("C:/x"), None)).unwrap();
        let [dev, web] = <[Launch; 2]>::try_from(launches_of(Mode::Dev, Path::new("C:/x"), None)).unwrap();
        assert_eq!(timeout_reason(&build), "Selo Ops ne répond pas sur http://127.0.0.1:3900 après 30 s.");
        assert_eq!(timeout_reason(&web), "Selo Ops ne répond pas sur http://localhost:3901 après 30 s.");
        let dev = timeout_reason(&dev);
        assert!(dev.starts_with("L'API de dev ne répond pas sur http://127.0.0.1:3902") && dev.contains("prises par une autre API"));
    }

    #[test]
    fn a_port_held_by_another_program_is_named_the_phone_s_on_either_loopback_address() {
        let free = || TcpListener::bind("127.0.0.1:0").unwrap().local_addr().unwrap().port();
        let on = |port, phone_port| Launch { port, phone_port, ..launches_of(Mode::Build, Path::new("C:/x"), None).remove(0) };
        let (port, phone_port) = (free(), free());
        assert_eq!(taken_port(&on(port, Some(phone_port))), None);
        for address in ["127.0.0.1", "::1"] {
            let _held = TcpListener::bind((address, phone_port)).unwrap();
            assert_eq!(taken_port(&on(port, Some(phone_port))), Some(phone_port), "{address}");
            assert_eq!(taken_port(&on(port, None)), None);
        }
        let _held = TcpListener::bind(("127.0.0.1", port)).unwrap();
        assert_eq!(taken_port(&on(port, Some(phone_port))), Some(port));
    }

    #[test]
    fn the_app_s_ports_are_distinct_and_outside_every_slot_and_demo_range() {
        // shortcut: the selo plugin's MAX_SLOTS (scripts/slots.mjs) copied here; raise it along with the plugin's.
        const MAX_SLOTS: u16 = 20;
        let ports = [BUILD_PORT, PHONE_PORT, DEV_API_PORT];
        for port in ports {
            for base in [3000, 3101, 5173, 5181] {
                assert!((0..MAX_SLOTS).all(|slot| base + 10 * slot != port), "a slot of {base} reaches {port}");
            }
            assert_eq!(ports.iter().filter(|other| **other == port).count(), 1, "{port} twice");
        }
    }

    #[test]
    fn only_selo_ops_own_page_counts_as_selo_ops() {
        assert!(is_selo_ops_page(b"HTTP/1.1 200 OK\r\nContent-Type: text/html\r\n\r\n<!doctype html><head><title>Selo Ops</title>"));
        assert!(!is_selo_ops_page(b"HTTP/1.1 404 Not Found\r\n\r\nCannot GET /"));
        assert!(!is_selo_ops_page(b"HTTP/1.1 200 OK\r\n\r\n<title>Another app</title>"));
    }
}

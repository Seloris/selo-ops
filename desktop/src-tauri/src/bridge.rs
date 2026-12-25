use std::ffi::OsString;
use std::os::windows::process::CommandExt;
use std::path::{Component, Path, PathBuf, Prefix};
use std::process::Command;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{channel, Receiver, RecvError, RecvTimeoutError, Sender};
use std::time::{Duration, Instant};

use tauri::webview::{PermissionKind, PermissionResponse};
use tauri::{AppHandle, Manager, State, Url, Webview};
use tauri_plugin_dialog::DialogExt;
use tauri_winrt_notification::Toast;
use windows::Win32::System::Power::{SetThreadExecutionState, ES_CONTINUOUS, ES_SYSTEM_REQUIRED};
use windows::Win32::System::Registry::{RegGetValueW, HKEY, HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
use windows::Win32::UI::Shell::ShellExecuteW;
use windows::Win32::UI::WindowsAndMessaging::SW_SHOWNORMAL;

use crate::process::{self, Mode, Runner};
use crate::tray::{self, Look};

// `desktop` BR-01: Selo Ops' own local addresses, the capability's too.
const ORIGINS: [&str; 2] = ["http://127.0.0.1:3900", "http://localhost:3901"];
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

// `desktop` BR-06: the microphone is granted to Selo Ops' own addresses alone, so that the dictation (`app` FR-19) never
// waits on WebView2's prompt; any other request, or any other page, is left to WebView2 as before. The top page's
// address: a frame of another site needs its `allow="microphone"` all the same.
pub fn permission_of(origin: &str, kind: PermissionKind) -> PermissionResponse {
    if kind == PermissionKind::Microphone && ORIGINS.contains(&origin) {
        PermissionResponse::Allow
    } else {
        PermissionResponse::Default
    }
}

pub fn on_permission_request(webview: Webview, kind: PermissionKind) -> PermissionResponse {
    webview.url().map_or(PermissionResponse::Default, |url| permission_of(&url.origin().ascii_serialization(), kind))
}

// Windows' privacy switches for the microphone: the device's, the user's, and « Autoriser les applications de bureau ».
const MIC_CONSENT: &str = r"Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\microphone";
const MIC_SWITCHES: [(HKEY, &str); 3] = [(HKEY_LOCAL_MACHINE, ""), (HKEY_CURRENT_USER, ""), (HKEY_CURRENT_USER, r"\NonPackaged")];

// Any switch off blocks the app's window; a value missing blocks nothing.
pub fn is_mic_blocked(values: &[Option<String>]) -> bool {
    values.iter().any(|value| value.as_deref() == Some("Deny"))
}

fn consent_value(root: HKEY, key: &str) -> Option<String> {
    let key = windows::core::HSTRING::from(key);
    let mut buffer = [0u16; 32];
    let mut size = std::mem::size_of_val(&buffer) as u32;
    let read = unsafe { RegGetValueW(root, &key, windows::core::w!("Value"), RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr().cast()), Some(&mut size)) };
    // `size` counts bytes, the closing NUL included.
    read.is_ok().then(|| String::from_utf16_lossy(&buffer[..(size as usize / 2).saturating_sub(1)]))
}

// `desktop` FR-13: whether Windows itself keeps the app from the microphone, asked by the page once a dictation's
// microphone is refused, so that it names what to open.
#[tauri::command]
pub fn mic_blocked(webview: Webview) -> Result<bool, String> {
    caller_origin(&webview)?;
    Ok(is_mic_blocked(&MIC_SWITCHES.map(|(root, tail)| consent_value(root, &format!("{MIC_CONSENT}{tail}")))))
}

// `desktop` FR-14: where the picker opens: the folder given, only when it exists on a drive; a network share is never
// contacted (`project` BR-75), and Windows opens the picker where it last was.
pub fn picker_start(start: &str) -> Option<PathBuf> {
    // The full Windows path, backslashes only: the picker opens no other.
    let folder = Path::new(start).is_absolute().then(|| std::path::absolute(start).ok()).flatten()?;
    let is_on_a_drive = matches!(folder.components().next(), Some(Component::Prefix(prefix)) if matches!(prefix.kind(), Prefix::Disk(_)));
    (is_on_a_drive && folder.is_dir()).then_some(folder)
}

static IS_PICKING: AtomicBool = AtomicBool::new(false);

// One picker at a time: held while it is open, given back however it ends.
struct PickerTurn<'a>(&'a AtomicBool);

impl<'a> PickerTurn<'a> {
    fn take(is_picking: &'a AtomicBool) -> Option<Self> {
        // Lazily: a turn built then thrown away would give the open picker's back.
        (!is_picking.swap(true, Ordering::AcqRel)).then(|| Self(is_picking))
    }
}

impl Drop for PickerTurn<'_> {
    fn drop(&mut self) {
        self.0.store(false, Ordering::Release);
    }
}

// `desktop` FR-14: Windows' own folder picker over the window; None once cancelled, or while one is already open. An
// error sends the page to its own list (`projects` FR-44). It waits on the person: never on the main thread.
#[tauri::command]
pub async fn pick_folder(webview: Webview, start: String) -> Result<Option<String>, String> {
    caller_origin(&webview)?;
    let Some(turn) = PickerTurn::take(&IS_PICKING) else { return Ok(None) };
    tauri::async_runtime::spawn_blocking(move || {
        let _turn = turn;
        let mut picker = webview.dialog().file().set_parent(&webview.window());
        if let Some(folder) = picker_start(&start) {
            picker = picker.set_directory(folder);
        }
        let Some(chosen) = picker.blocking_pick_folder() else { return Ok(None) };
        let path = chosen.into_path().map_err(|error| error.to_string())?;
        path.into_os_string().into_string().map(Some).map_err(|_| "the folder's name is not valid Unicode".to_string())
    })
    .await
    .map_err(|error| error.to_string())?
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

// `desktop` BR-07: how long one ask of the page keeps Windows awake. The page asks again on each read of the sessions, so
// a page that dies, or whose window is hidden and slowed down, holds the machine no longer than this.
const AWAKE_LEASE: Duration = Duration::from_secs(5 * 60);

// What is left of a lease asked at `asked`; none once it ran out, or when nothing was asked.
fn lease_left(asked: Option<Instant>, now: Instant, lease: Duration) -> Option<Duration> {
    lease.checked_sub(now.saturating_duration_since(asked?)).filter(|left| !left.is_zero())
}

// Holds a lease renewed by each ask, `set` told to hold then to let go, until the app drops its side.
fn hold_while_asked(asks: &Receiver<()>, lease: Duration, set: impl Fn(bool)) {
    let mut asked = None;
    loop {
        let ask = match lease_left(asked, Instant::now(), lease) {
            Some(left) => asks.recv_timeout(left),
            None => {
                if asked.take().is_some() {
                    set(false);
                }
                asks.recv().map_err(|RecvError| RecvTimeoutError::Disconnected)
            }
        };
        match ask {
            Ok(()) => {
                asked = Some(Instant::now());
                set(true);
            }
            Err(RecvTimeoutError::Timeout) => {}
            Err(RecvTimeoutError::Disconnected) => return,
        }
    }
}

// The system alone: the screen may turn off, and a sleep the person asks for is never prevented.
fn set_awake(is_awake: bool) {
    unsafe { SetThreadExecutionState(if is_awake { ES_CONTINUOUS | ES_SYSTEM_REQUIRED } else { ES_CONTINUOUS }) };
}

// Windows ties the request to the thread that made it: one thread holds it, as long as the app lives.
pub struct Awake(Sender<()>);

impl Awake {
    pub fn start() -> Self {
        let (sender, asks) = channel();
        std::thread::spawn(move || hold_while_asked(&asks, AWAKE_LEASE, set_awake));
        Self(sender)
    }
}

// `desktop` BR-07: asked by the page while a session's work must go on.
#[tauri::command]
pub fn keep_awake(webview: Webview, awake: State<Awake>) -> Result<(), String> {
    caller_origin(&webview)?;
    awake.0.send(()).map_err(|error| error.to_string())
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

// `desktop` FR-11: « Mode » in « Réglages », as the tray menu's; an unknown mode is refused while parsing.
#[tauri::command]
pub fn set_mode(app: AppHandle, webview: Webview, mode: Mode) -> Result<(), String> {
    caller_origin(&webview)?;
    tray::switch_mode(&app, mode);
    Ok(())
}

// The installer outlives the app it replaces: no console, out of the app's process group.
const DETACHED_PROCESS: u32 = 0x0000_0008;
const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;

// `desktop` BR-02: Tauri's installer name, `Selo Ops_{M}.{m}.{p}_{arch}_{lang}.msi`, read as the API reads it
// (`app` FR-27); the version is (MAJOR, MINOR), compared as numbers (`app` BR-01).
pub fn installer_version(file: &str) -> Option<(u64, u64)> {
    fn number(part: Option<&str>) -> Option<u64> {
        part.filter(|part| !part.is_empty() && part.bytes().all(|byte| byte.is_ascii_digit()))?.parse().ok()
    }
    let (version, tail) = file.strip_prefix("Selo Ops_")?.strip_suffix(".msi")?.split_once('_')?;
    if tail.is_empty() || tail.contains(['/', '\\']) {
        return None;
    }
    let mut parts = version.split('.');
    let found = (number(parts.next())?, number(parts.next())?);
    number(parts.next())?;
    parts.next().is_none().then_some(found)
}

pub fn newest_installer(dir: &Path) -> Option<(PathBuf, (u64, u64))> {
    std::fs::read_dir(dir)
        .ok()?
        .filter_map(Result::ok)
        .filter_map(|entry| installer_version(entry.file_name().to_str()?).map(|version| (entry.path(), version)))
        .max_by_key(|(_, version)| *version)
}

// The system's msiexec by its full path: a bare name is looked up in the app's own folder first.
fn msiexec() -> PathBuf {
    PathBuf::from(std::env::var_os("SystemRoot").unwrap_or_else(|| r"C:\Windows".into())).join("System32").join("msiexec.exe")
}

// The checkout's path mixes `/` and `..`, which msiexec cannot open: it gets the full Windows path, backslashes only.
pub fn install_command(installer: &Path) -> std::io::Result<(PathBuf, Vec<OsString>)> {
    Ok((msiexec(), vec!["/i".into(), std::path::absolute(installer)?.into()]))
}

// `desktop` FR-10, BR-02: the newest installer of `dir`, only when newer than the app, chosen here, never by the page;
// the error is the reason the page shows after « Impossible de lancer l'installeur : ».
pub fn install(dir: &Path, app_version: (u64, u64), spawn: impl FnOnce(&Path, &[OsString]) -> std::io::Result<()>) -> Result<(), String> {
    let (installer, version) = newest_installer(dir).ok_or_else(|| format!("aucun installeur dans {}", dir.display()))?;
    if version <= app_version {
        return Err(format!("l'installeur ({}.{}) n'est pas plus récent que l'app ({}.{})", version.0, version.1, app_version.0, app_version.1));
    }
    let (program, args) = install_command(&installer).map_err(|error| error.to_string())?;
    spawn(&program, &args).map_err(|error| error.to_string())
}

// `desktop` FR-10: « Mettre à jour » in the window; once the installer runs, the app quits, stopping what it started.
#[tauri::command]
pub fn install_update(app: AppHandle, webview: Webview) -> Result<(), String> {
    caller_origin(&webview)?;
    let version = &app.package_info().version;
    install(&Path::new(process::CHECKOUT).join("dist"), (version.major, version.minor), |program, args| {
        Command::new(program).args(args).creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP).spawn().map(drop)
    })?;
    app.exit(0);
    Ok(())
}

// `desktop` FR-07: the links the system hands the app, at its start or to the running one.
pub fn open_links(app: &AppHandle, links: &[Url]) {
    if let Some(path) = links.iter().find_map(|link| deep_link_path(link.as_str())) {
        tray::show_window(app);
        app.state::<Runner>().open_path(app, &path);
    }
}

// `desktop` BR-05: a claude.ai artifact's address, the web's `isArtifactHref` (sessions-live FR-146).
pub fn is_artifact_url(url: &Url) -> bool {
    let path = url.path();
    let id = path.strip_prefix("/artifact/").or_else(|| path.strip_prefix("/code/artifact/")).or_else(|| path.strip_prefix("/public/artifacts/"));
    url.scheme() == "https"
        && url.host_str() == Some("claude.ai")
        && url.port().is_none()
        && url.username().is_empty()
        && url.password().is_none()
        && id.map(|id| id.strip_suffix('/').unwrap_or(id)).is_some_and(|id| !id.is_empty() && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-'))
}

// `desktop` BR-05: an address of this machine, such as an app's (`apps` FR-03) or a server's, never a remote host.
fn is_local_url(url: &Url) -> bool {
    matches!(url.scheme(), "http" | "https")
        && matches!(url.host_str(), Some("localhost" | "127.0.0.1" | "[::1]"))
        && url.username().is_empty()
        && url.password().is_none()
}

fn leaves_the_window(url: &Url) -> bool {
    is_artifact_url(url) || is_local_url(url)
}

// `desktop` FR-12, BR-05: the window opens no other window; an artifact goes to the default browser, signed in to
// claude.ai, where a webview's sign-in could not be relied on, and a local address there too. ShellExecute takes the
// address as one argument, never through a shell that would split it.
pub fn new_window<R: tauri::Runtime>(url: Url) -> tauri::webview::NewWindowResponse<R> {
    if leaves_the_window(&url) {
        let file = windows::core::HSTRING::from(url.as_str());
        unsafe { ShellExecuteW(None, windows::core::w!("open"), &file, None, None, SW_SHOWNORMAL) };
    }
    tauri::webview::NewWindowResponse::Deny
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
    fn only_a_claude_ai_artifact_s_https_address_leaves_the_window() {
        let is = |url: &str| is_artifact_url(&Url::parse(url).expect("a test URL"));
        assert!(is("https://claude.ai/artifact/69c6U4SrhCn2AZvtNNnLqN"));
        assert!(is("https://claude.ai/artifact/69c6U4SrhCn2AZvtNNnLqN?org=0f1e2d3c-aaaa#part"));
        assert!(is("https://claude.ai/code/artifact/0f1e2d3c-aaaa-bbbb-cccc-123456789abc/"));
        assert!(is("https://claude.ai/public/artifacts/0f1e2d3c-aaaa-bbbb-cccc-123456789abc"));
        assert!(!is("http://claude.ai/artifact/abc"));
        assert!(!is("https://claude.ai.evil.com/artifact/abc"));
        assert!(!is("https://www.claude.ai/artifact/abc"));
        assert!(!is("https://claude.ai:8443/artifact/abc"));
        assert!(!is("https://user@claude.ai/artifact/abc"));
        assert!(!is("https://claude.ai/artifact/"));
        assert!(!is("https://claude.ai/artifact/abc/../../api"));
        assert!(!is("https://claude.ai/artifact/abc/x"));
        assert!(!is("https://claude.ai/chat/abc"));
        assert!(!is("http://127.0.0.1:3900/help"));
    }

    #[test]
    fn a_local_app_s_address_leaves_the_window_too() {
        let leaves = |url: &str| leaves_the_window(&Url::parse(url).expect("a test URL"));
        assert!(leaves("http://localhost:5173/"));
        assert!(leaves("http://127.0.0.1:3000/todos?x=1"));
        assert!(leaves("https://localhost:5174/"));
        assert!(leaves("http://[::1]:5173/"));
        assert!(leaves("https://claude.ai/artifact/69c6U4SrhCn2AZvtNNnLqN"));
        assert!(!leaves("http://user@localhost:5173/"));
        assert!(!leaves("http://:pw@localhost/"));
        assert!(!leaves("http://localhost./"));
        assert!(!leaves("http://localhost.evil.com:5173/"));
        assert!(!leaves("http://192.168.1.10:5173/"));
        assert!(!leaves("https://example.com/"));
        assert!(!leaves("file:///C:/Windows/notepad.exe"));
        assert!(!leaves("ftp://localhost/"));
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
    fn only_tauri_installer_names_give_a_version() {
        assert_eq!(installer_version("Selo Ops_0.10.0_x64_en-US.msi"), Some((0, 10)));
        assert_eq!(installer_version("Selo Ops_1.2.3_x64_en-US.msi"), Some((1, 2)));
        assert_eq!(installer_version("Selo Ops_0.10_x64_en-US.msi"), None);
        assert_eq!(installer_version("Selo Ops_0.10.0.1_x64_en-US.msi"), None);
        assert_eq!(installer_version("Selo Ops_0.x.0_x64_en-US.msi"), None);
        assert_eq!(installer_version("Other_0.10.0_x64_en-US.msi"), None);
        assert_eq!(installer_version("Selo Ops_0.10.0_x64_en-US.exe"), None);
        assert_eq!(installer_version("Selo Ops_0.10.0_.msi"), None);
    }

    fn installers(name: &str, files: &[&str]) -> PathBuf {
        let dir = std::env::temp_dir().join(format!("selo-ops-desktop-test-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        for file in files {
            std::fs::write(dir.join(file), "").unwrap();
        }
        dir
    }

    #[test]
    fn the_newest_installer_is_picked_by_number_and_foreign_files_ignored() {
        let dir = installers("newest", &["Selo Ops_0.9.0_x64_en-US.msi", "Selo Ops_0.10.0_x64_en-US.msi", "Selo Ops_9.9.9.msi", "notes.txt"]);
        assert_eq!(newest_installer(&dir), Some((dir.join("Selo Ops_0.10.0_x64_en-US.msi"), (0, 10))));
        assert_eq!(newest_installer(&dir.join("missing")), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_installer_runs_through_msiexec() {
        // The checkout's path as the build hands it: forward slashes, `..`, a space in a folder's name.
        let (program, args) = install_command(Path::new("C:/My Work/desktop/src-tauri/../../dist/Selo Ops_0.10.0_x64_en-US.msi")).unwrap();
        assert!(program.is_absolute() && program.ends_with(r"System32\msiexec.exe"));
        assert_eq!(args, vec![OsString::from("/i"), OsString::from(r"C:\My Work\dist\Selo Ops_0.10.0_x64_en-US.msi")]);
    }

    #[test]
    fn the_install_starts_only_an_installer_newer_than_the_app() {
        let dir = installers("install", &["Selo Ops_0.10.0_x64_en-US.msi"]);
        let mut started = Vec::new();
        assert!(install(&dir, (0, 9), |program, args| {
            started.push((program.to_path_buf(), args.to_vec()));
            Ok(())
        })
        .is_ok());
        assert_eq!(started, vec![(msiexec(), vec![OsString::from("/i"), dir.join("Selo Ops_0.10.0_x64_en-US.msi").into_os_string()])]);
        let refuse = |version| install(&dir, version, |_, _| panic!("no installer may start"));
        assert!(refuse((0, 10)).unwrap_err().contains("pas plus récent"));
        assert!(refuse((1, 0)).is_err());
        assert!(install(&dir.join("missing"), (0, 1), |_, _| panic!("no installer may start")).unwrap_err().starts_with("aucun installeur"));
        let failed = install(&dir, (0, 9), |_, _| Err(std::io::Error::other("refusé")));
        assert_eq!(failed, Err("refusé".to_string()));
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_bridge_s_origins_are_the_two_modes_addresses_and_the_mode_reads_its_two_values_only() {
        assert_eq!(ORIGINS, [Mode::Build.url().as_str(), Mode::Dev.url().as_str()]);
        assert_eq!(serde_json::from_str::<Mode>("\"dev\"").ok(), Some(Mode::Dev));
        assert_eq!(serde_json::from_str::<Mode>("\"build\"").ok(), Some(Mode::Build));
        assert!(serde_json::from_str::<Mode>("\"prod\"").is_err());
    }

    #[test]
    fn the_microphone_alone_is_granted_and_to_selo_ops_own_addresses_only() {
        let allowed = |origin, kind| matches!(permission_of(origin, kind), PermissionResponse::Allow);
        assert!(allowed("http://127.0.0.1:3900", PermissionKind::Microphone));
        assert!(allowed("http://localhost:3901", PermissionKind::Microphone));
        assert!(!allowed("http://localhost:3900", PermissionKind::Microphone));
        assert!(!allowed("https://claude.ai", PermissionKind::Microphone));
        assert!(!allowed("http://127.0.0.1:3900", PermissionKind::Camera));
        assert!(matches!(permission_of("http://127.0.0.1:3900", PermissionKind::Camera), PermissionResponse::Default));
        assert!(matches!(permission_of("https://example.com", PermissionKind::Microphone), PermissionResponse::Default));
    }

    #[test]
    fn the_microphone_reads_blocked_when_one_of_windows_switches_is_off() {
        let text = |value: &str| Some(value.to_string());
        assert!(!is_mic_blocked(&[text("Allow"), text("Allow"), text("Allow")]));
        assert!(!is_mic_blocked(&[None, None, None]));
        assert!(is_mic_blocked(&[text("Allow"), text("Allow"), text("Deny")]));
        assert!(is_mic_blocked(&[text("Deny"), None, text("Allow")]));
    }

    #[test]
    fn this_machine_s_switches_read_without_error() {
        // Read-only: whatever this machine's choice, each switch reads as Allow, Deny or missing.
        for (root, tail) in MIC_SWITCHES {
            let value = consent_value(root, &format!("{MIC_CONSENT}{tail}"));
            assert!(matches!(value.as_deref(), None | Some("Allow") | Some("Deny")), "{value:?}");
        }
    }

    #[test]
    fn the_picker_opens_at_the_folder_given_only_when_it_is_there() {
        let dir = std::env::temp_dir().join(format!("selo-ops-desktop-test-picker-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let file = dir.join("notes.txt");
        std::fs::write(&file, "").unwrap();
        let start = |path: &Path| picker_start(&path.to_string_lossy());
        assert_eq!(start(&dir), Some(dir.clone()));
        assert_eq!(picker_start(&dir.to_string_lossy().replace('\\', "/")), Some(dir.clone()));
        assert_eq!(start(&file), None);
        assert_eq!(start(&dir.join("gone")), None);
        std::fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn the_picker_opens_at_no_empty_relative_or_network_path() {
        // `src` exists beside the tests: a relative path is refused for what it is.
        for start in ["", "src", r"\\localhost\C$", "//localhost/C$", r"\\?\UNC\localhost\C$", r"\\.\C:\"] {
            assert_eq!(picker_start(start), None, "{start}");
        }
    }

    #[test]
    fn one_picker_opens_at_a_time() {
        let is_picking = AtomicBool::new(false);
        let first = PickerTurn::take(&is_picking);
        assert!(first.is_some());
        assert!(PickerTurn::take(&is_picking).is_none());
        // The refused click left the first one its turn.
        assert!(PickerTurn::take(&is_picking).is_none());
        drop(first);
        assert!(PickerTurn::take(&is_picking).is_some());
    }

    #[test]
    fn the_picker_is_granted_to_selo_ops_two_addresses_alone() {
        let capability: serde_json::Value = serde_json::from_str(include_str!("../capabilities/selo-ops.json")).unwrap();
        assert!(capability["permissions"].as_array().unwrap().contains(&"allow-pick-folder".into()));
        assert_eq!(capability["remote"]["urls"], serde_json::json!(ORIGINS.map(|origin| format!("{origin}/*"))));
        let local: serde_json::Value = serde_json::from_str(include_str!("../capabilities/local.json")).unwrap();
        assert!(!local["permissions"].as_array().unwrap().contains(&"allow-pick-folder".into()));
    }

    #[test]
    fn a_lease_runs_from_its_last_ask_and_runs_out() {
        let lease = Duration::from_secs(300);
        let asked = Instant::now();
        let at = |seconds| asked + Duration::from_secs(seconds);
        assert_eq!(lease_left(None, asked, lease), None);
        assert_eq!(lease_left(Some(asked), asked, lease), Some(lease));
        assert_eq!(lease_left(Some(asked), at(299), lease), Some(Duration::from_secs(1)));
        assert_eq!(lease_left(Some(asked), at(300), lease), None);
        assert_eq!(lease_left(Some(asked), at(9000), lease), None);
        // Renewed: the later ask counts alone.
        assert_eq!(lease_left(Some(at(200)), at(300), lease), Some(Duration::from_secs(200)));
    }

    #[test]
    fn windows_is_held_on_an_ask_let_go_once_when_it_runs_out_and_held_again_on_the_next() {
        let (ask, asks) = channel();
        let (told, tells) = channel();
        let holder = std::thread::spawn(move || hold_while_asked(&asks, Duration::from_millis(20), |is_awake| told.send(is_awake).expect("the test listens")));
        let next = || tells.recv_timeout(Duration::from_secs(10));
        for _ in 0..2 {
            ask.send(()).expect("the holder runs");
            assert_eq!(next(), Ok(true));
            assert_eq!(next(), Ok(false));
        }
        drop(ask);
        holder.join().expect("the holder ends with the app");
        assert!(tells.try_recv().is_err());
    }

    #[test]
    fn windows_is_asked_to_keep_the_system_alone_awake_then_nothing() {
        // The call gives the thread's request as it was before it; this test's thread takes its own away with it.
        let previous = || unsafe { SetThreadExecutionState(ES_CONTINUOUS) };
        set_awake(true);
        assert_eq!(previous(), ES_CONTINUOUS | ES_SYSTEM_REQUIRED);
        set_awake(true);
        set_awake(false);
        assert_eq!(previous(), ES_CONTINUOUS);
    }

    #[test]
    fn a_long_text_is_cut_with_an_ellipsis() {
        assert_eq!(cut("abc", 3), "abc");
        assert_eq!(cut("abcd", 3), "abc…");
    }
}

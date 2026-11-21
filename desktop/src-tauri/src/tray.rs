use std::sync::{Mutex, OnceLock};
use std::time::{Duration, Instant};

use tauri::image::Image;
use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use serde::Deserialize;
use tauri::{AppHandle, Manager, WebviewWindow, Wry};
use windows::Win32::Foundation::{LPARAM, WPARAM};
use windows::Win32::UI::WindowsAndMessaging::{CreateIconFromResourceEx, SendMessageW, ICON_BIG, LR_DEFAULTCOLOR, WM_SETICON};
use tauri_plugin_autostart::ManagerExt;

use crate::process::{self, Mode, Runner};

const TRAY: &str = "main";
const RED: [u8; 4] = [0xe5, 0x48, 0x4d, 0xff];
const WHITE: [u8; 4] = [0xff, 0xff, 0xff, 0xff];

// `desktop` FR-03: shows the window, in front.
pub fn show_window(app: &AppHandle) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

// When the window last lost the focus: a click in the notification area takes it before the click arrives.
#[derive(Default)]
pub struct FocusLost(Mutex<Option<Instant>>);

impl FocusLost {
    pub fn set(&self, is_focused: bool) {
        if let Ok(mut lost) = self.0.lock() {
            *lost = if is_focused { None } else { Some(Instant::now()) };
        }
    }

    fn is_recent(&self) -> bool {
        self.0.lock().ok().and_then(|lost| *lost).is_some_and(|at| at.elapsed() < Duration::from_millis(400))
    }
}

// `desktop` FR-03: a click shows the window, or hides it when it is in front.
fn toggle_window(app: &AppHandle) {
    let Some(window) = app.get_webview_window("main") else { return };
    let had_focus = window.is_focused().unwrap_or(false) || app.state::<FocusLost>().is_recent();
    let is_in_front = window.is_visible().unwrap_or(false) && !window.is_minimized().unwrap_or(false) && had_focus;
    if is_in_front {
        let _ = window.hide();
    } else {
        show_window(app);
    }
}

// app FR-24: the app icon's look, computed by the page.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Look {
    Question,
    Working,
    Done,
    Idle,
}

// app FR-24: the look's simplified drawing, at 32 px, for the tray and the taskbar button.
fn look_png(look: Look) -> &'static [u8] {
    match look {
        Look::Question => include_bytes!("../icons/tray-question.png"),
        Look::Working => include_bytes!("../icons/tray-working.png"),
        Look::Done => include_bytes!("../icons/tray-done.png"),
        Look::Idle => include_bytes!("../icons/tray-idle.png"),
    }
}

fn look_icon(look: Look) -> Image<'static> {
    Image::from_bytes(look_png(look)).expect("an embedded icon")
}

// The look's icon handle for the taskbar, made once per look: a new one on each read would leak a GDI handle.
fn taskbar_icon(look: Look) -> Option<isize> {
    const _: () = assert!(Look::Idle as usize == 3, "one cached icon per look");
    static ICONS: [OnceLock<Option<isize>>; 4] = [const { OnceLock::new() }; 4];
    *ICONS[look as usize].get_or_init(|| {
        // SAFETY: the bytes are a whole PNG, which Windows reads as an icon resource (format version 3).
        unsafe { CreateIconFromResourceEx(look_png(look), true, 0x0003_0000, 32, 32, LR_DEFAULTCOLOR) }.ok().map(|icon| icon.0 as isize)
    })
}

// `desktop` FR-05: Tauri's window icon is the small one (the title bar); the taskbar button shows the big one, set here.
fn set_taskbar_look(window: &WebviewWindow, look: Look) {
    if let (Ok(hwnd), Some(icon)) = (window.hwnd(), taskbar_icon(look)) {
        // SAFETY: a window of this app and an icon handle kept for the app's whole life.
        unsafe { SendMessageW(hwnd, WM_SETICON, Some(WPARAM(ICON_BIG as usize)), Some(LPARAM(icon))) };
    }
}

// The mode's two checks, set again by the menu and by the command line (FR-04, FR-09).
struct ModeChecks {
    build: CheckMenuItem<Wry>,
    dev: CheckMenuItem<Wry>,
}

// `desktop` FR-04, FR-09: a switch stops what the app started and starts the other mode; the same mode, nothing.
pub fn switch_mode(app: &AppHandle, mode: Mode) {
    if let Some(checks) = app.try_state::<ModeChecks>() {
        // A click toggles a check: both are set again from the chosen mode.
        let _ = checks.build.set_checked(mode == Mode::Build);
        let _ = checks.dev.set_checked(mode == Mode::Dev);
    }
    let mut settings = process::load_settings(app);
    if settings.mode != mode {
        settings.mode = mode;
        process::save_settings(app, &settings);
        process::start(app);
    }
}

// `desktop` FR-04: the tray icon and its menu.
pub fn create(app: &AppHandle, mode: Mode) -> tauri::Result<()> {
    let build = CheckMenuItem::with_id(app, "mode-build", "Build", true, mode == Mode::Build, None::<&str>)?;
    let dev = CheckMenuItem::with_id(app, "mode-dev", "Dev", true, mode == Mode::Dev, None::<&str>)?;
    let autostart = CheckMenuItem::with_id(app, "autostart", "Lancer au démarrage de Windows", true, app.autolaunch().is_enabled().unwrap_or(false), None::<&str>)?;
    let menu = Menu::with_items(
        app,
        &[
            &MenuItem::with_id(app, "open", "Ouvrir", true, None::<&str>)?,
            &Submenu::with_items(app, "Mode", true, &[&build, &dev])?,
            &MenuItem::with_id(app, "restart", "Redémarrer l'API", true, None::<&str>)?,
            &autostart,
            &PredefinedMenuItem::separator(app)?,
            &MenuItem::with_id(app, "quit", "Quitter", true, None::<&str>)?,
        ],
    )?;
    app.manage(ModeChecks { build, dev });
    TrayIconBuilder::with_id(TRAY)
        .icon(look_icon(Look::Idle))
        .tooltip("Selo Ops")
        .menu(&menu)
        .show_menu_on_left_click(false)
        .on_menu_event(move |app, event| match event.id().as_ref() {
            "open" => show_window(app),
            id @ ("mode-build" | "mode-dev") => switch_mode(app, if id == "mode-dev" { Mode::Dev } else { Mode::Build }),
            "restart" => process::start(app),
            "autostart" => {
                let launcher = app.autolaunch();
                let wanted = autostart.is_checked().unwrap_or(false);
                let done = if wanted { launcher.enable() } else { launcher.disable() };
                if done.is_err() {
                    let _ = autostart.set_checked(launcher.is_enabled().unwrap_or(false));
                }
            }
            "quit" => {
                app.state::<Runner>().stop_on_quit();
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click { button: MouseButton::Left, button_state: MouseButtonState::Up, .. } = event {
                toggle_window(tray.app_handle());
            }
        })
        .build(app)?;
    Ok(())
}

// `desktop` FR-05: the look on the tray icon, the title bar and the taskbar button, the count
// on the taskbar button's badge and the tooltip; no look, the icons stay as they are.
pub fn set_state(app: &AppHandle, count: u32, look: Option<Look>) {
    if let Some(tray) = app.tray_by_id(TRAY) {
        if let Some(look) = look {
            let _ = tray.set_icon(Some(look_icon(look)));
        }
        let _ = tray.set_tooltip(Some(tooltip_text(count)));
    }
    if let Some(window) = app.get_webview_window("main") {
        if let Some(look) = look {
            let _ = window.set_icon(look_icon(look));
            set_taskbar_look(&window, look);
        }
        let _ = window.set_overlay_icon(badge_text(count).map(|text| badge_icon(&text)));
    }
}

pub fn tooltip_text(count: u32) -> String {
    match count {
        0 => "Selo Ops".into(),
        1 => "1 session à traiter".into(),
        n => format!("{n} sessions à traiter"),
    }
}

// Windows has no badge count: the overlay icon is drawn from this text.
pub fn badge_text(count: u32) -> Option<String> {
    match count {
        0 => None,
        1..=9 => Some(count.to_string()),
        _ => Some("9+".into()),
    }
}

fn paint_circle(rgba: &mut [u8], width: u32, cx: f32, cy: f32, radius: f32) {
    let (pixels, _) = rgba.as_chunks_mut::<4>();
    for (i, pixel) in pixels.iter_mut().enumerate() {
        let (x, y) = ((i as u32 % width) as f32 + 0.5, (i as u32 / width) as f32 + 0.5);
        if (x - cx).powi(2) + (y - cy).powi(2) <= radius * radius {
            *pixel = RED;
        }
    }
}

// 3 x 5 glyphs, one row of three bits each.
fn glyph(c: char) -> [u8; 5] {
    match c {
        '0' => [7, 5, 5, 5, 7],
        '1' => [2, 6, 2, 2, 7],
        '2' => [7, 1, 7, 4, 7],
        '3' => [7, 1, 7, 1, 7],
        '4' => [5, 5, 7, 1, 1],
        '5' => [7, 4, 7, 1, 7],
        '6' => [7, 4, 7, 5, 7],
        '7' => [7, 1, 1, 1, 1],
        '8' => [7, 5, 7, 5, 7],
        '9' => [7, 5, 7, 1, 7],
        '+' => [0, 2, 7, 2, 0],
        _ => [0; 5],
    }
}

// A red disc with the text in white, 32 x 32: Windows scales it down on the taskbar button.
fn badge_icon(text: &str) -> Image<'static> {
    const SIZE: u32 = 32;
    let mut rgba = vec![0u8; (SIZE * SIZE * 4) as usize];
    paint_circle(&mut rgba, SIZE, 16.0, 16.0, 16.0);
    let chars: Vec<char> = text.chars().collect();
    let scale = if chars.len() == 1 { 4 } else { 3 };
    let gap = scale;
    let text_width = chars.len() as u32 * 3 * scale + (chars.len() as u32 - 1) * gap;
    let (left, top) = ((SIZE - text_width) / 2, (SIZE - 5 * scale) / 2);
    for (n, c) in chars.iter().enumerate() {
        let x0 = left + n as u32 * (3 * scale + gap);
        for (row, bits) in glyph(*c).iter().enumerate() {
            for col in 0..3u32 {
                if bits & (4 >> col) == 0 {
                    continue;
                }
                for dy in 0..scale {
                    for dx in 0..scale {
                        let (x, y) = (x0 + col * scale + dx, top + row as u32 * scale + dy);
                        let i = ((y * SIZE + x) * 4) as usize;
                        rgba[i..i + 4].copy_from_slice(&WHITE);
                    }
                }
            }
        }
    }
    Image::new_owned(rgba, SIZE, SIZE)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_badge_reads_the_count_up_to_nine_then_nine_plus_and_nothing_at_zero() {
        assert_eq!(badge_text(0), None);
        assert_eq!(badge_text(1).as_deref(), Some("1"));
        assert_eq!(badge_text(9).as_deref(), Some("9"));
        assert_eq!(badge_text(10).as_deref(), Some("9+"));
    }

    #[test]
    fn the_tooltip_says_how_many_sessions_wait() {
        assert_eq!(tooltip_text(0), "Selo Ops");
        assert_eq!(tooltip_text(1), "1 session à traiter");
        assert_eq!(tooltip_text(3), "3 sessions à traiter");
    }

    const LOOKS: [Look; 4] = [Look::Question, Look::Working, Look::Done, Look::Idle];

    #[test]
    fn each_look_has_its_embedded_icon() {
        for look in LOOKS {
            assert_eq!(look_icon(look).width(), 32);
        }
    }

    #[test]
    fn each_look_has_a_drawing_of_its_own() {
        let drawings: std::collections::HashSet<_> = LOOKS.map(look_png).into_iter().collect();
        assert_eq!(drawings.len(), 4);
    }

    #[test]
    fn each_look_has_a_taskbar_icon_made_once() {
        for look in LOOKS {
            let icon = taskbar_icon(look);
            assert!(icon.is_some_and(|handle| handle != 0));
            assert_eq!(taskbar_icon(look), icon);
        }
    }

    #[test]
    fn the_badge_icon_is_drawn_inside_its_square() {
        for text in ["1", "9+"] {
            let icon = badge_icon(text);
            assert_eq!((icon.width(), icon.height(), icon.rgba().len()), (32, 32, 32 * 32 * 4));
            assert!(icon.rgba().as_chunks::<4>().0.contains(&WHITE));
        }
    }
}

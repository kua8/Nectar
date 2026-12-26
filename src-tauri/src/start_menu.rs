//! Nectar's own Start menu: the lone Win tap, handing it back to Windows, and the menu's data.

use std::os::windows::process::CommandExt;
use std::sync::atomic::{AtomicBool, AtomicIsize, AtomicU64, Ordering};
use std::time::{Duration, Instant};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewUrl, WebviewWindow, WebviewWindowBuilder};
use windows::core::PCWSTR;
use windows::Win32::Foundation::HWND;

use crate::state::*;

/// How long the page gets to answer a tap before Windows' own Start opens instead.
const ACK_TIMEOUT_MS: i64 = 700;
/// The same when the tap closes an open menu, where a slow moment should not bring up Windows' Start.
const CLOSE_ACK_TIMEOUT_MS: i64 = 2000;

static TOGGLE_SEQ: AtomicU64 = AtomicU64::new(0);
static TOGGLE_ACKED: AtomicU64 = AtomicU64::new(0);
static PREVIOUS_FOREGROUND: AtomicIsize = AtomicIsize::new(0);
/// The window whose menu has the keyboard.
static OPEN_HWND: AtomicIsize = AtomicIsize::new(0);

/// Window for the full screen and search bar styles. It only exists while one of them is chosen.
pub const SCREEN: &str = "start";
static SCREEN_BUILDING: AtomicBool = AtomicBool::new(false);
/// The open search bar. The notch is kept right behind it, it would cover the bar otherwise.
static SEARCH_BAR_HWND: AtomicIsize = AtomicIsize::new(0);

#[derive(Clone, Copy, Default)]
struct TapState {
    style_is_nectar: bool,
    legacy: bool,
    taskbar_hidden: bool,
    dock_ready: bool,
    fullscreen: bool,
    shutting_down: bool,
    modifier_held: bool,
    windows_start_open: bool,
}

/// Only claims the tap when the menu can really open. Everything else stays with Windows.
fn claims_tap(s: TapState) -> bool {
    s.style_is_nectar
        && !s.legacy
        && s.taskbar_hidden
        && s.dock_ready
        && !s.fullscreen
        && !s.shutting_down
        && !s.modifier_held
        && !s.windows_start_open
}

/// "windows" keeps the native menu. Styles this version doesn't know fall back to the default one.
fn style_is_nectar(value: Option<&str>) -> bool {
    value != Some("windows")
}

/// These styles open in their own window instead of the dock.
fn uses_screen(value: Option<&str>) -> bool {
    matches!(value, Some("fullscreen" | "search"))
}

fn start_style(app: &AppHandle) -> Option<String> {
    crate::utils::get_setting_str(app, "nectar-start-menu")
}

fn style_ready(style: Option<&str>) -> bool {
    let screen = uses_screen(style);
    start_menu_ready().lock().is_ok_and(|m| m.iter().any(|(label, ready)| *ready && (label == SCREEN) == screen))
}

pub fn should_claim_tap(app: &AppHandle) -> bool {
    use windows::Win32::UI::Input::KeyboardAndMouse::{GetAsyncKeyState, VK_CONTROL, VK_MENU, VK_SHIFT};
    let setting = |key: &str| crate::utils::get_setting_str(app, key);
    let held = |vk: u16| unsafe { GetAsyncKeyState(vk as i32) as u16 & 0x8000 != 0 };
    let style = start_style(app);
    let state = TapState {
        style_is_nectar: style_is_nectar(style.as_deref()),
        legacy: setting("nectar-legacy-mode").as_deref() == Some("true"),
        taskbar_hidden: NATIVE_TASKBAR_HIDDEN.load(Ordering::Relaxed),
        dock_ready: style_ready(style.as_deref()),
        fullscreen: CURRENT_FOREGROUND_FULLSCREEN.load(Ordering::Relaxed),
        shutting_down: SHUTTING_DOWN.load(Ordering::Relaxed),
        modifier_held: held(VK_CONTROL.0) || held(VK_MENU.0) || held(VK_SHIFT.0),
        windows_start_open: false,
    };
    claims_tap(state) && claims_tap(TapState { windows_start_open: crate::commands::is_start_menu_open(), ..state })
}

/// The page that opens the menu: the dock on the cursor's monitor, the main one, or the menu's own window.
fn target_window(app: &AppHandle) -> Option<String> {
    if uses_screen(start_style(app).as_deref()) {
        return get_flag(start_menu_ready(), SCREEN).then(|| SCREEN.to_string());
    }
    let usable = |label: &str| {
        get_flag(start_menu_ready(), label)
            && app.get_webview_window(label).is_some_and(|w| w.is_visible().unwrap_or(false))
    };
    let cursor = crate::services::cursor_monitor_origin();
    app.webview_windows()
        .into_iter()
        .filter(|(label, _)| is_dock_label(label) && usable(label))
        .find(|(_, window)| {
            let origin = window.hwnd().ok().and_then(crate::services::monitor_rect_for_hwnd).map(|(x, y, _, _)| (x, y));
            origin.is_some() && origin == cursor
        })
        .map(|(label, _)| label)
        .or_else(|| usable("dock").then(|| "dock".to_string()))
}

#[derive(Clone, Serialize)]
struct Toggle {
    id: u64,
    /// Too late to act after this, Windows' Start is about to open.
    until: i64,
}

/// Asks the page to open or close its menu. Without an answer, Windows' Start opens and the page
/// loses the key until it reports in again.
pub fn request_toggle(app: AppHandle) {
    let id = TOGGLE_SEQ.fetch_add(1, Ordering::SeqCst) + 1;
    let at = crate::utils::get_now_ms();
    tauri::async_runtime::spawn_blocking(move || {
        let label = target_window(&app);
        if let Some(label) = &label {
            let front = unsafe { windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow() }.0 as isize;
            let open = front != 0 && front == OPEN_HWND.load(Ordering::Relaxed);
            let timeout = if open { CLOSE_ACK_TIMEOUT_MS } else { ACK_TIMEOUT_MS };
            let _ = app.emit_to(label.as_str(), "start-menu-toggle", Toggle { id, until: at + timeout - 100 });
            let start = Instant::now();
            while start.elapsed() < Duration::from_millis(timeout as u64) {
                if TOGGLE_ACKED.load(Ordering::SeqCst) >= id {
                    return;
                }
                std::thread::sleep(Duration::from_millis(10));
            }
            set_flag(start_menu_ready(), label, false);
        }
        if SHUTTING_DOWN.load(Ordering::Relaxed) {
            return;
        }
        crate::diagnostics::log(&format!("start menu: no answer from {label:?}, opening the Windows one"));
        crate::commands::open_native_start();
    });
}

#[tauri::command]
pub fn start_menu_report_ready(window: WebviewWindow, ready: bool) {
    set_flag(start_menu_ready(), window.label(), ready);
}

#[tauri::command]
pub fn start_menu_ack(id: u64) {
    TOGGLE_ACKED.fetch_max(id, Ordering::SeqCst);
}

#[tauri::command]
pub fn start_menu_focus(window: WebviewWindow) {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let Ok(hwnd) = window.hwnd() else { return };
    OPEN_HWND.store(hwnd.0 as isize, Ordering::Relaxed);
    let previous = unsafe { GetForegroundWindow() };
    if previous != hwnd {
        PREVIOUS_FOREGROUND.store(previous.0 as isize, Ordering::Relaxed);
    }
    let host = window.as_ref().window();
    crate::commands::take_foreground(&host);
    crate::commands::set_window_keyboard_focus(host, true);
    let _ = AsRef::<tauri::Webview>::as_ref(&window).set_focus();
}

#[tauri::command]
pub fn start_menu_has_focus(window: WebviewWindow) -> bool {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    window.hwnd().is_ok_and(|hwnd| unsafe { GetForegroundWindow() } == hwnd)
}

/// `restore` gives focus back to the window that had it, for a menu closed without opening anything.
#[tauri::command]
pub fn start_menu_blur(window: WebviewWindow, restore: bool) {
    use windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow;
    let Ok(hwnd) = window.hwnd() else { return };
    OPEN_HWND.store(0, Ordering::Relaxed);
    let was_focused = unsafe { GetForegroundWindow() } == hwnd;
    crate::commands::set_window_keyboard_focus(window.as_ref().window(), false);
    let previous = PREVIOUS_FOREGROUND.swap(0, Ordering::Relaxed);
    if restore && was_focused && previous != 0 {
        crate::tray_icons::restore_foreground(HWND(previous as *mut _));
    }
}

/// Same as a Windows key tap, for the dock's Start button.
#[tauri::command]
pub fn start_screen_toggle(app: AppHandle) {
    request_toggle(app);
}

/// Its page crashed: Windows' Start has the key while a new window is made. A page that dies right
/// away is left alone, until the style is picked again or Nectar restarts.
fn replace_crashed_screen(app: &AppHandle, built: Instant) {
    set_flag(start_menu_ready(), SCREEN, false);
    if SHUTTING_DOWN.load(Ordering::Relaxed) {
        return;
    }
    let app = app.clone();
    // Out of the WebView2 callback before touching the window.
    tauri::async_runtime::spawn(async move {
        remove_screen(&app);
        if built.elapsed() < Duration::from_secs(30) {
            crate::diagnostics::log("start menu: its page crashed right after it was made, not trying again");
            return;
        }
        crate::diagnostics::log("start menu: its page crashed, making a new one");
        tokio::time::sleep(Duration::from_millis(1500)).await;
        start_screen_prepare(app).await;
    });
}

fn remove_screen(app: &AppHandle) {
    set_flag(start_menu_ready(), SCREEN, false);
    SEARCH_BAR_HWND.store(0, Ordering::Relaxed);
    crate::start_preview::hide();
    if let Some(window) = app.get_webview_window(SCREEN) {
        // Clears the note that this window holds the keyboard.
        start_menu_blur(window.clone(), false);
        let _ = window.destroy();
    }
}

/// Creates or removes the menu's own window to match the chosen style.
#[tauri::command]
pub async fn start_screen_prepare(app: AppHandle) {
    if SCREEN_BUILDING.swap(true, Ordering::SeqCst) {
        return;
    }
    let wanted = uses_screen(start_style(&app).as_deref());
    match app.get_webview_window(SCREEN) {
        Some(_) if !wanted => remove_screen(&app),
        None if wanted && !SHUTTING_DOWN.load(Ordering::Relaxed) => {
            if let Err(e) = build_screen(&app) {
                crate::diagnostics::log(&format!("start menu: could not create its window: {e}"));
            }
        }
        _ => {}
    }
    SCREEN_BUILDING.store(false, Ordering::SeqCst);
}

fn build_screen(app: &AppHandle) -> tauri::Result<()> {
    let window = WebviewWindowBuilder::new(app, SCREEN, WebviewUrl::App("start.html".into()))
        .title("Nectar Start")
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .maximizable(false)
        .minimizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build()?;
    let built = Instant::now();
    let handle = app.clone();
    crate::services::on_webview_failure(&window, move || replace_crashed_screen(&handle, built));
    let host = window.clone();
    window.on_window_event(move |event| {
        if let tauri::WindowEvent::CloseRequested { api, .. } = event {
            api.prevent_close();
            let _ = host.emit_to(SCREEN, "start-screen-close", ());
        }
    });
    Ok(())
}

/// Search bar window in logical pixels, before the interface scale.
const SEARCH_BAR_SIZE: (f64, f64) = (680.0, 560.0);

/// (x, y, width, height) of the menu's window on a monitor, in physical pixels.
fn screen_rect(monitor: (i32, i32, i32, i32), factor: f64, search_bar: bool) -> (i32, i32, i32, i32) {
    let (x, y, w, h) = monitor;
    if !search_bar {
        return monitor;
    }
    let width = ((SEARCH_BAR_SIZE.0 * factor) as i32).min(w);
    let height = ((SEARCH_BAR_SIZE.1 * factor) as i32).min(h);
    (x + (w - width) / 2, y, width, height)
}

/// Shows the menu's window on the monitor with the cursor and gives it the keyboard.
#[tauri::command]
pub fn start_screen_show(window: WebviewWindow, scale: f64) {
    use windows::Win32::UI::WindowsAndMessaging::{SetWindowPos, HWND_TOPMOST, SWP_NOACTIVATE};
    let app = window.app_handle().clone();
    let Ok(hwnd) = window.hwnd() else { return };
    let search_bar = start_style(&app).as_deref() == Some("search");
    let origin = crate::services::cursor_monitor_origin();
    let monitors = app.available_monitors().unwrap_or_default();
    let monitor = monitors
        .iter()
        .find(|m| Some((m.position().x, m.position().y)) == origin)
        .or_else(|| monitors.first());
    if let Some(monitor) = monitor {
        let area = (monitor.position().x, monitor.position().y, monitor.size().width as i32, monitor.size().height as i32);
        let (x, y, w, h) = screen_rect(area, monitor.scale_factor() * scale.clamp(0.5, 3.0), search_bar);
        // Moving to a monitor with another DPI resizes the window, so the second call sets the final size.
        for _ in 0..2 {
            let _ = unsafe { SetWindowPos(hwnd, Some(HWND_TOPMOST), x, y, w, h, SWP_NOACTIVATE) };
        }
    }
    SEARCH_BAR_HWND.store(if search_bar { hwnd.0 as isize } else { 0 }, Ordering::Relaxed);
    let previous = unsafe { windows::Win32::UI::WindowsAndMessaging::GetForegroundWindow() };
    if previous != hwnd {
        PREVIOUS_FOREGROUND.store(previous.0 as isize, Ordering::Relaxed);
    }
    let _ = window.show();
    start_menu_focus(window);
    if !search_bar {
        // The notch and dock stay in front and usable.
        crate::services::raise_panel_windows(&app);
    }
}

#[tauri::command]
pub fn start_screen_hide(window: WebviewWindow, restore: bool) {
    crate::start_preview::hide();
    SEARCH_BAR_HWND.store(0, Ordering::Relaxed);
    start_menu_blur(window.clone(), restore);
    let _ = window.hide();
}

/// What a panel window is placed behind when it is raised.
pub fn raise_behind(hwnd: HWND) -> Option<HWND> {
    let bar = SEARCH_BAR_HWND.load(Ordering::Relaxed);
    (bar != 0 && bar != hwnd.0 as isize).then_some(HWND(bar as *mut _))
}

fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

fn user_sid() -> Option<String> {
    use windows::Win32::Foundation::{CloseHandle, LocalFree, HANDLE, HLOCAL};
    use windows::Win32::Security::Authorization::ConvertSidToStringSidW;
    use windows::Win32::Security::{GetTokenInformation, TokenUser, TOKEN_QUERY, TOKEN_USER};
    use windows::Win32::System::Threading::{GetCurrentProcess, OpenProcessToken};
    unsafe {
        let mut token = HANDLE::default();
        OpenProcessToken(GetCurrentProcess(), TOKEN_QUERY, &mut token).ok()?;
        // u64 keeps the buffer aligned for TOKEN_USER.
        let mut buffer = [0u64; 32];
        let mut len = 0u32;
        let read = GetTokenInformation(token, TokenUser, Some(buffer.as_mut_ptr().cast()), std::mem::size_of_val(&buffer) as u32, &mut len);
        let _ = CloseHandle(token);
        read.ok()?;
        let user = &*(buffer.as_ptr() as *const TOKEN_USER);
        let mut text = windows::core::PWSTR::null();
        ConvertSidToStringSidW(user.User.Sid, &mut text).ok()?;
        let sid = text.to_string().ok();
        let _ = LocalFree(Some(HLOCAL(text.0.cast())));
        sid
    }
}

fn account_picture() -> Option<String> {
    use base64::Engine;
    use windows::Win32::System::Registry::{RegGetValueW, HKEY_LOCAL_MACHINE, RRF_RT_REG_SZ};
    let key = wide(&format!("SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\AccountPicture\\Users\\{}", user_sid()?));
    ["Image96", "Image192", "Image64"].iter().find_map(|name| {
        let name = wide(name);
        let mut buffer = [0u16; 520];
        let mut size = std::mem::size_of_val(&buffer) as u32;
        let read = unsafe {
            RegGetValueW(HKEY_LOCAL_MACHINE, PCWSTR(key.as_ptr()), PCWSTR(name.as_ptr()), RRF_RT_REG_SZ, None, Some(buffer.as_mut_ptr().cast()), Some(&mut size))
        };
        read.ok().ok()?;
        let end = buffer.iter().position(|c| *c == 0)?;
        let path = String::from_utf16_lossy(&buffer[..end]);
        let mime = if path.to_lowercase().ends_with(".png") { "png" } else { "jpeg" };
        let data = std::fs::read(path).ok()?;
        Some(format!("data:image/{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(data)))
    })
}

fn display_name() -> String {
    use windows::Win32::Security::Authentication::Identity::{GetUserNameExW, NameDisplay};
    let mut buffer = [0u16; 256];
    let mut len = buffer.len() as u32;
    let full = unsafe { GetUserNameExW(NameDisplay, Some(windows::core::PWSTR(buffer.as_mut_ptr())), &mut len) };
    if full && len > 0 {
        let name = String::from_utf16_lossy(&buffer[..len as usize]).trim_matches('\0').trim().to_string();
        if !name.is_empty() {
            return name;
        }
    }
    std::env::var("USERNAME").unwrap_or_default()
}

#[derive(Serialize)]
pub struct StartUser {
    name: String,
    picture: Option<String>,
}

#[tauri::command]
pub async fn start_menu_user() -> StartUser {
    tauri::async_runtime::spawn_blocking(|| StartUser { name: display_name(), picture: account_picture() })
        .await
        .unwrap_or(StartUser { name: String::new(), picture: None })
}

#[derive(Serialize)]
pub struct RecentFile {
    name: String,
    path: String,
    opened_ms: i64,
}

/// Target as stored in the shortcut. Resolving it could wait on a drive that's gone.
fn stored_target(link: &std::path::Path) -> Option<String> {
    use windows::core::Interface;
    use windows::Win32::System::Com::{CoCreateInstance, IPersistFile, CLSCTX_ALL, STGM};
    use windows::Win32::UI::Shell::{IShellLinkW, ShellLink};
    unsafe {
        let shell_link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_ALL).ok()?;
        let file: IPersistFile = shell_link.cast().ok()?;
        let path = wide(&link.to_string_lossy());
        file.Load(PCWSTR(path.as_ptr()), STGM(0)).ok()?;
        let mut buffer = [0u16; 1024];
        shell_link.GetPath(&mut buffer, std::ptr::null_mut(), 0).ok()?;
        let end = buffer.iter().position(|c| *c == 0)?;
        (end > 0).then(|| String::from_utf16_lossy(&buffer[..end]))
    }
}

fn recent_files(limit: usize) -> Vec<RecentFile> {
    let Some(dir) = std::env::var_os("APPDATA").map(|d| std::path::Path::new(&d).join("Microsoft\\Windows\\Recent")) else {
        return Vec::new();
    };
    let Ok(entries) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut links: Vec<(i64, std::path::PathBuf)> = entries
        .flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")))
        .filter_map(|e| {
            let modified = e.metadata().ok()?.modified().ok()?;
            let ms = modified.duration_since(std::time::UNIX_EPOCH).ok()?.as_millis() as i64;
            Some((ms, e.path()))
        })
        .collect();
    links.sort_by_key(|(ms, _)| std::cmp::Reverse(*ms));

    let mut files: Vec<RecentFile> = Vec::new();
    for (opened_ms, link) in links.into_iter().take(limit * 5) {
        if files.len() >= limit {
            break;
        }
        let Some(path) = stored_target(&link) else { continue };
        // Network paths are left out: checking one that is offline can take many seconds.
        if path.starts_with("\\\\") || !std::path::Path::new(&path).is_file() {
            continue;
        }
        if files.iter().any(|f| f.path.eq_ignore_ascii_case(&path)) {
            continue;
        }
        let name = std::path::Path::new(&path).file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        files.push(RecentFile { name, path, opened_ms });
    }
    files
}

#[tauri::command]
pub async fn start_menu_recent(limit: usize) -> Vec<RecentFile> {
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    tauri::async_runtime::spawn_blocking(move || {
        let com = unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED) }.is_ok();
        let files = recent_files(limit.min(40));
        if com {
            unsafe { CoUninitialize() };
        }
        files
    })
    .await
    .unwrap_or_default()
}

/// Opens Explorer's search for the text, for files the menu itself doesn't list.
#[tauri::command]
pub async fn start_menu_search_files(window: WebviewWindow, query: String) {
    let query = query.trim().to_string();
    if query.is_empty() {
        return;
    }
    let host = window.as_ref().window();
    tauri::async_runtime::spawn_blocking(move || {
        crate::commands::take_foreground(&host);
        crate::commands::launch_path(&file_search_uri(&query), None);
    });
}

fn file_search_uri(query: &str) -> String {
    let encoded: String = query
        .bytes()
        .map(|b| if b.is_ascii_alphanumeric() { (b as char).to_string() } else { format!("%{b:02X}") })
        .collect();
    format!("search-ms:query={encoded}&")
}

#[tauri::command]
pub async fn start_menu_power(action: String) -> Result<(), String> {
    const CREATE_NO_WINDOW: u32 = 0x0800_0000;
    let shutdown = |args: &[&str]| {
        std::process::Command::new("shutdown.exe")
            .args(args)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map(|_| ())
            .map_err(|e| e.to_string())
    };
    // /t 0 lets apps with unsaved work stop it. A longer delay would force them closed.
    match action.as_str() {
        "lock" => unsafe { windows::Win32::System::Shutdown::LockWorkStation() }.map_err(|e| e.to_string()),
        "sleep" => {
            tauri::async_runtime::spawn_blocking(|| unsafe {
                let _ = windows::Win32::System::Power::SetSuspendState(false, false, false);
            });
            Ok(())
        }
        "signout" => shutdown(&["/l"]),
        "restart" => shutdown(&["/r", "/t", "0"]),
        "shutdown" => shutdown(&["/s", "/hybrid", "/t", "0"]),
        other => Err(format!("unknown power action: {other}")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ready() -> TapState {
        TapState { style_is_nectar: true, taskbar_hidden: true, dock_ready: true, ..Default::default() }
    }

    #[test]
    fn claims_the_tap_only_when_the_menu_can_open() {
        assert!(claims_tap(ready()));
        for blocked in [
            TapState { style_is_nectar: false, ..ready() },
            TapState { legacy: true, ..ready() },
            TapState { taskbar_hidden: false, ..ready() },
            TapState { dock_ready: false, ..ready() },
            TapState { fullscreen: true, ..ready() },
            TapState { shutting_down: true, ..ready() },
            TapState { modifier_held: true, ..ready() },
            TapState { windows_start_open: true, ..ready() },
        ] {
            assert!(!claims_tap(blocked));
        }
    }

    #[test]
    fn only_the_windows_style_keeps_the_native_menu() {
        assert!(style_is_nectar(None));
        assert!(style_is_nectar(Some("nectar")));
        assert!(style_is_nectar(Some("fullscreen")));
        assert!(!style_is_nectar(Some("windows")));
    }

    #[test]
    fn only_two_styles_use_their_own_window() {
        assert!(uses_screen(Some("fullscreen")));
        assert!(uses_screen(Some("search")));
        assert!(!uses_screen(Some("nectar")));
        assert!(!uses_screen(Some("windows")));
        assert!(!uses_screen(None));
    }

    #[test]
    fn search_bar_sits_at_the_top_center_of_its_monitor() {
        assert_eq!(screen_rect((1920, 0, 2560, 1440), 1.0, false), (1920, 0, 2560, 1440));
        assert_eq!(screen_rect((1920, 0, 2560, 1440), 1.0, true), (1920 + 940, 0, 680, 560));
        assert_eq!(screen_rect((0, 0, 800, 480), 2.0, true), (0, 0, 800, 480));
    }

    #[test]
    fn file_search_text_cannot_add_parameters() {
        assert_eq!(file_search_uri("a b&crumb=x"), "search-ms:query=a%20b%26crumb%3Dx&");
        assert_eq!(file_search_uri("é"), "search-ms:query=%C3%A9&");
    }
}

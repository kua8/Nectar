use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;

use tauri::{AppHandle, Manager};
use windows::Win32::Foundation::HWND;
use windows::Win32::UI::WindowsAndMessaging::{IsWindowVisible, ShowWindow, SW_HIDE, SW_SHOWNOACTIVATE};

static PAUSED: AtomicBool = AtomicBool::new(false);
static HIDDEN: Mutex<Vec<isize>> = Mutex::new(Vec::new());

/// Hides the notch and dock and removes the input hooks while a full-screen app is in front.
pub fn update(app: &AppHandle, fullscreen: bool) {
    let pause = fullscreen && crate::utils::get_setting_str(app, "nectar-game-mode").as_deref() == Some("true");
    if PAUSED.swap(pause, Ordering::SeqCst) == pause {
        return;
    }
    crate::diagnostics::log(if pause { "game mode: paused" } else { "game mode: resumed" });
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || apply(&handle, pause));
}

fn apply(app: &AppHandle, pause: bool) {
    crate::services::set_input_hooks_paused(pause);
    let mut hidden = HIDDEN.lock().unwrap_or_else(|e| e.into_inner());
    if pause {
        for (label, window) in app.webview_windows() {
            if !(crate::state::is_dock_label(&label) || crate::state::is_notch_label(&label)) {
                continue;
            }
            let Ok(hwnd) = window.hwnd() else { continue };
            unsafe {
                if IsWindowVisible(hwnd).as_bool() {
                    let _ = ShowWindow(hwnd, SW_HIDE);
                    hidden.push(hwnd.0 as isize);
                }
            }
        }
    } else {
        for hwnd in hidden.drain(..) {
            let _ = unsafe { ShowWindow(HWND(hwnd as *mut _), SW_SHOWNOACTIVATE) };
        }
    }
}

use std::sync::atomic::{AtomicU32, Ordering};
use tauri::{AppHandle, Emitter};
use windows::Win32::System::Threading::GetCurrentThreadId;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    RegisterHotKey, UnregisterHotKey, HOT_KEY_MODIFIERS, MOD_ALT, MOD_CONTROL, MOD_NOREPEAT, MOD_SHIFT, MOD_WIN, VK_LCONTROL,
    VK_LMENU, VK_LSHIFT, VK_LWIN,
};
use windows::Win32::UI::WindowsAndMessaging::{GetMessageW, PeekMessageW, PostThreadMessageW, MSG, PM_NOREMOVE, WM_APP, WM_HOTKEY, WM_USER};
use windows::Win32::Foundation::{LPARAM, WPARAM};

const HOTKEYS: [(i32, &str, &str); 2] = [
    (1, "nectar-notch-hotkey", "notch-hotkey-toggle"),
    (2, "nectar-notch-cycle-hotkey", "notch-hotkey-cycle"),
];
const RELOAD: u32 = WM_APP + 1;

static THREAD_ID: AtomicU32 = AtomicU32::new(0);

fn register(app: &AppHandle, id: i32, setting: &str) {
    let Some(spec) = crate::utils::get_setting_str(app, setting).filter(|s| !s.trim().is_empty()) else { return };
    let Some((modifiers, key)) = crate::launchers::parse_shortcut(&spec) else {
        crate::diagnostics::log(&format!("hotkey: could not read \"{spec}\""));
        return;
    };
    let mut mods = MOD_NOREPEAT;
    for m in modifiers {
        mods |= match m {
            VK_LCONTROL => MOD_CONTROL,
            VK_LMENU => MOD_ALT,
            VK_LSHIFT => MOD_SHIFT,
            VK_LWIN => MOD_WIN,
            _ => HOT_KEY_MODIFIERS(0),
        };
    }
    if let Err(e) = unsafe { RegisterHotKey(None, id, mods, key.0 as u32) } {
        crate::diagnostics::log(&format!("hotkey: could not register \"{spec}\": {e}"));
    }
}

fn apply(app: &AppHandle) {
    for (id, setting, _) in HOTKEYS {
        let _ = unsafe { UnregisterHotKey(None, id) };
        register(app, id, setting);
    }
}

pub fn start(app: AppHandle) {
    std::thread::spawn(move || unsafe {
        let mut msg = MSG::default();
        let _ = PeekMessageW(&mut msg, None, WM_USER, WM_USER, PM_NOREMOVE);
        THREAD_ID.store(GetCurrentThreadId(), Ordering::SeqCst);
        apply(&app);
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {
            match msg.message {
                WM_HOTKEY => {
                    if let Some((_, _, event)) = HOTKEYS.iter().find(|(id, _, _)| *id as usize == msg.wParam.0) {
                        let _ = app.emit(event, ());
                    }
                }
                RELOAD => apply(&app),
                _ => {}
            }
        }
    });
}

pub fn reload() {
    let id = THREAD_ID.load(Ordering::SeqCst);
    if id != 0 {
        unsafe {
            let _ = PostThreadMessageW(id, RELOAD, WPARAM(0), LPARAM(0));
        }
    }
}

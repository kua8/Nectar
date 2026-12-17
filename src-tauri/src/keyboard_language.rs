use windows::Win32::Globalization::{GetLocaleInfoW, LOCALE_SISO639LANGNAME};
use windows::Win32::UI::Input::KeyboardAndMouse::GetKeyboardLayout;
use windows::Win32::UI::WindowsAndMessaging::{GetForegroundWindow, GetWindowThreadProcessId};

/// Two or three letters for the layout of the window being typed into.
#[tauri::command]
pub fn get_keyboard_language() -> Option<String> {
    unsafe {
        let thread = GetWindowThreadProcessId(GetForegroundWindow(), None);
        let language = GetKeyboardLayout(thread).0 as usize as u32 & 0xFFFF;
        if language == 0 {
            return None;
        }
        let mut name = [0u16; 9];
        let length = GetLocaleInfoW(language, LOCALE_SISO639LANGNAME, Some(&mut name));
        (length > 1).then(|| String::from_utf16_lossy(&name[..length as usize - 1]).to_uppercase())
    }
}

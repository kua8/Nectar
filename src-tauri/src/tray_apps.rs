// Windows remembers every program that has shown a tray icon, with its path and a picture of the icon.
use std::collections::HashSet;

use base64::Engine;
use serde::Serialize;
use windows::core::{w, BOOL, GUID, PCWSTR, PWSTR};
use windows::Win32::Foundation::{CloseHandle, HWND, LPARAM};
use windows::Win32::System::Com::{CLSIDFromString, CoTaskMemFree};
use windows::Win32::System::Diagnostics::ToolHelp::{
    CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W, TH32CS_SNAPPROCESS,
};
use windows::Win32::System::Registry::{
    RegCloseKey, RegEnumKeyExW, RegGetValueW, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_READ,
    REG_ROUTINE_FLAGS, RRF_RT_REG_BINARY, RRF_RT_REG_SZ,
};
use windows::Win32::UI::Shell::{SHGetKnownFolderPath, ShellExecuteW, KF_FLAG_DEFAULT};
use windows::Win32::UI::WindowsAndMessaging::{
    EnumWindows, GetWindowTextLengthW, GetWindowThreadProcessId, IsWindowVisible, SW_SHOWNORMAL,
};

use crate::commands::{friendly_process_name, process_image_path};

#[derive(Serialize)]
pub struct TrayApp {
    path: String,
    name: String,
    icon: Option<String>,
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

unsafe fn value(key: HKEY, sub: PCWSTR, name: PCWSTR, kind: REG_ROUTINE_FLAGS) -> Option<Vec<u8>> {
    let mut size = 0u32;
    RegGetValueW(key, sub, name, kind, None, None, Some(&mut size)).ok().ok()?;
    let mut data = vec![0u8; size as usize];
    RegGetValueW(key, sub, name, kind, None, Some(data.as_mut_ptr().cast()), Some(&mut size)).ok().ok()?;
    data.truncate(size as usize);
    Some(data)
}

/// Paths under well-known folders are stored as `{folder id}\rest`.
unsafe fn expand(path: &str) -> String {
    let Some((id, rest)) = path.split_once('}').filter(|_| path.starts_with('{')) else {
        return path.to_string();
    };
    let id = wide(&format!("{id}}}"));
    let folder = CLSIDFromString(PCWSTR(id.as_ptr()))
        .and_then(|guid: GUID| SHGetKnownFolderPath(&guid, KF_FLAG_DEFAULT, None));
    match folder {
        Ok(raw) => {
            let folder = String::from_utf16_lossy(raw.as_wide());
            CoTaskMemFree(Some(raw.0 as *const _));
            format!("{folder}{rest}")
        }
        Err(_) => path.to_string(),
    }
}

/// Lower-cased exe path of every running process, with its process id.
unsafe fn running() -> Vec<(String, u32)> {
    let mut out = Vec::new();
    let Ok(snapshot) = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0) else { return out };
    let mut entry = PROCESSENTRY32W { dwSize: std::mem::size_of::<PROCESSENTRY32W>() as u32, ..Default::default() };
    let mut more = Process32FirstW(snapshot, &mut entry).is_ok();
    while more {
        if let Some(path) = process_image_path(entry.th32ProcessID) {
            out.push((path.to_lowercase(), entry.th32ProcessID));
        }
        more = Process32NextW(snapshot, &mut entry).is_ok();
    }
    let _ = CloseHandle(snapshot);
    out
}

fn list() -> Vec<TrayApp> {
    let mut apps = Vec::new();
    unsafe {
        let mut root = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, w!("Control Panel\\NotifyIconSettings"), None, KEY_READ, &mut root).is_err() {
            return apps;
        }
        let alive: HashSet<String> = running().into_iter().map(|(path, _)| path).collect();
        let mut seen = HashSet::new();
        for index in 0.. {
            let mut name = [0u16; 128];
            let mut length = name.len() as u32;
            if RegEnumKeyExW(root, index, Some(PWSTR(name.as_mut_ptr())), &mut length, None, None, None, None).is_err() {
                break;
            }
            let sub = PCWSTR(name.as_ptr());
            let Some(raw) = value(root, sub, w!("ExecutablePath"), RRF_RT_REG_SZ) else { continue };
            let units: Vec<u16> = raw.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect();
            let path = expand(String::from_utf16_lossy(&units).trim_end_matches('\0'));
            let lower = path.to_lowercase();
            let file = lower.rsplit('\\').next().unwrap_or_default().to_string();
            if file == "explorer.exe" || file == "nectar.exe" || !alive.contains(&lower) || !seen.insert(file) {
                continue;
            }
            let icon = value(root, sub, w!("IconSnapshot"), RRF_RT_REG_BINARY)
                .filter(|png| png.starts_with(b"\x89PNG"))
                .map(|png| format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png)));
            apps.push(TrayApp { name: friendly_process_name(&path), path, icon });
        }
        let _ = RegCloseKey(root);
    }
    apps.sort_by_key(|app| app.name.to_lowercase());
    apps
}

struct Search {
    pids: HashSet<u32>,
    found: Option<HWND>,
}

unsafe extern "system" fn find_window(hwnd: HWND, data: LPARAM) -> BOOL {
    let search = &mut *(data.0 as *mut Search);
    let mut pid = 0;
    GetWindowThreadProcessId(hwnd, Some(&mut pid));
    if search.pids.contains(&pid) && IsWindowVisible(hwnd).as_bool() && GetWindowTextLengthW(hwnd) > 0 {
        search.found = Some(hwnd);
        return false.into();
    }
    true.into()
}

#[tauri::command]
pub async fn tray_apps() -> Result<Vec<TrayApp>, String> {
    tauri::async_runtime::spawn_blocking(list).await.map_err(|e| e.to_string())
}

/// Brings the app's window forward, or starts it again so a single-instance app shows one.
#[tauri::command]
pub async fn open_tray_app(path: String) -> Result<(), String> {
    if !tray_apps().await?.iter().any(|app| app.path == path) {
        return Err("That program isn't running any more.".to_string());
    }
    let window = unsafe {
        let wanted = path.to_lowercase();
        let mut search = Search {
            pids: running().into_iter().filter(|(p, _)| *p == wanted).map(|(_, pid)| pid).collect(),
            found: None,
        };
        let _ = EnumWindows(Some(find_window), LPARAM(&mut search as *mut Search as isize));
        search.found.map(|hwnd| hwnd.0 as isize)
    };
    match window {
        Some(hwnd) => crate::commands::focus_window(hwnd).await,
        None => unsafe {
            let file = wide(&path);
            ShellExecuteW(None, w!("open"), PCWSTR(file.as_ptr()), PCWSTR::null(), PCWSTR::null(), SW_SHOWNORMAL);
        },
    }
    Ok(())
}

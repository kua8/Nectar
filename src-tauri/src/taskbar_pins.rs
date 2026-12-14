
use std::os::windows::process::CommandExt;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;
use windows::Win32::System::Com::{CoCreateInstance, CoTaskMemFree, IPersistFile, CLSCTX_ALL, STGM};
use windows::Win32::UI::Shell::{
    ExtractIconExW, IShellLinkW, SHGetNameFromIDList, ShellLink,
    SIGDN_DESKTOPABSOLUTEPARSING,
};
use windows::Win32::UI::WindowsAndMessaging::DestroyIcon;
use windows::core::{Interface, PCWSTR};

use crate::types::AppInfo;
use crate::utils::{icon_to_base64, resolve_shortcut};

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

fn taskbar_dir() -> Option<PathBuf> {
    let appdata = std::env::var("APPDATA").ok()?;
    Some(Path::new(&appdata).join(r"Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar"))
}

fn lnk_files() -> Vec<PathBuf> {
    let Some(dir) = taskbar_dir() else { return Vec::new() };
    let Ok(read) = std::fs::read_dir(dir) else { return Vec::new() };
    read.filter_map(|e| e.ok())
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")))
        .collect()
}

fn web_app_shortcut_candidates() -> Vec<PathBuf> {
    let mut out = lnk_files();
    let mut dirs: Vec<PathBuf> = Vec::new();
    if let Ok(appdata) = std::env::var("APPDATA") {
        dirs.push(Path::new(&appdata).join(r"Microsoft\Windows\Start Menu\Programs"));
    }
    if let Ok(profile) = std::env::var("USERPROFILE") {
        dirs.push(Path::new(&profile).join("Desktop"));
    }
    while let Some(dir) = dirs.pop() {
        let Ok(read) = std::fs::read_dir(&dir) else { continue };
        for entry in read.flatten() {
            let p = entry.path();
            if p.is_dir() {
                dirs.push(p);
            } else if p.extension().is_some_and(|x| x.eq_ignore_ascii_case("lnk")) {
                out.push(p);
            }
        }
    }
    out
}

pub fn shortcut_for_web_app(app_id: &str) -> Option<String> {
    static CACHE: std::sync::Mutex<Option<std::collections::HashMap<String, Option<String>>>> = std::sync::Mutex::new(None);
    if let Some(hit) = CACHE.lock().ok().and_then(|g| g.as_ref().and_then(|m| m.get(app_id).cloned())) {
        if hit.as_deref().is_none_or(|p| Path::new(p).exists()) {
            return hit;
        }
    }
    let needle = format!("--app-id={}", app_id.to_lowercase());
    let found = web_app_shortcut_candidates().into_iter().find_map(|lnk| {
        let lnk = lnk.to_string_lossy().to_string();
        let (_, args) = resolve_shortcut(&lnk)?;
        args.to_lowercase().contains(&needle).then_some(lnk)
    });
    if let Ok(mut g) = CACHE.lock() {
        g.get_or_insert_with(Default::default).insert(app_id.to_string(), found.clone());
    }
    found
}

fn taskband_favorites() -> Option<Vec<u8>> {
    let out = std::process::Command::new("reg")
        .args(["query", r"HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\Taskband", "/v", "Favorites"])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .ok()?;
    let text = String::from_utf8_lossy(&out.stdout);
    let hex = text.lines().find(|l| l.contains("REG_BINARY"))?.split("REG_BINARY").nth(1)?.trim().to_string();
    (0..hex.len() / 2).map(|i| u8::from_str_radix(&hex[i * 2..i * 2 + 2], 16).ok()).collect()
}

/// Tells the dock whenever Windows rewrites the taskbar's pin list.
pub fn watch(app: tauri::AppHandle) {
    use tauri::Emitter;
    use windows::Win32::System::Registry::{
        RegNotifyChangeKeyValue, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, REG_NOTIFY_CHANGE_LAST_SET,
    };
    std::thread::spawn(move || unsafe {
        let mut key = HKEY::default();
        let subkey = windows::core::w!(r"Software\Microsoft\Windows\CurrentVersion\Explorer\Taskband");
        if RegOpenKeyExW(HKEY_CURRENT_USER, subkey, None, KEY_NOTIFY, &mut key).0 != 0 {
            return;
        }
        while RegNotifyChangeKeyValue(key, false, REG_NOTIFY_CHANGE_LAST_SET, None, false).0 == 0 {
            // Windows writes the list and its shortcut files in several steps.
            std::thread::sleep(std::time::Duration::from_millis(700));
            let _ = app.emit("taskbar-pins-changed", ());
        }
    });
}

fn find_bytes(hay: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() { return None; }
    hay.windows(needle.len()).position(|w| w == needle)
}

unsafe fn store_item_path(lnk: &Path) -> Option<String> {
    let shell_link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_ALL).ok()?;
    let persist: IPersistFile = shell_link.cast().ok()?;
    let wide: Vec<u16> = lnk.to_string_lossy().encode_utf16().chain(std::iter::once(0)).collect();
    persist.Load(PCWSTR(wide.as_ptr()), STGM(0)).ok()?;

    let pidl = shell_link.GetIDList().ok()?;
    let name = SHGetNameFromIDList(pidl, SIGDN_DESKTOPABSOLUTEPARSING).ok();
    CoTaskMemFree(Some(pidl as *const _));
    let name = name?;
    let s = String::from_utf16_lossy(PCWSTR(name.0).as_wide());
    CoTaskMemFree(Some(name.0 as *const _));

    let lower = s.to_lowercase();
    lower.strip_prefix("shell:appsfolder\\").map(|_| format!("shell:AppsFolder\\{}", &s["shell:AppsFolder\\".len()..]))
}

fn version_of(name: &str) -> Option<Vec<u32>> {
    if let Some(rest) = name.strip_prefix("app-") {
        let parts: Vec<u32> = rest.split('.').filter_map(|s| s.parse().ok()).collect();
        return Some(parts);
    }
    let parts: Vec<u32> = name.split('.').map(|s| s.parse().ok()).collect::<Option<_>>()?;
    (parts.len() > 1).then_some(parts)
}

pub fn latest_versioned_exe(root: &Path, exe_name: &std::ffi::OsStr) -> Option<PathBuf> {
    let mut current = Vec::new();
    let mut versions = Vec::new();
    for entry in std::fs::read_dir(root).into_iter().flatten().flatten() {
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let name = entry.file_name().to_string_lossy().to_string();
        if name.starts_with("current") {
            current.push(path);
        } else if let Some(v) = version_of(&name) {
            versions.push((v, path));
        }
    }
    versions.sort_by(|a, b| a.0.cmp(&b.0));
    current
        .into_iter()
        .chain(versions.into_iter().rev().map(|(_, p)| p))
        .map(|d| d.join(exe_name))
        .find(|p| p.exists())
}

pub fn resolve_stale_exe(path: &str) -> Option<String> {
    let p = Path::new(path);
    if p.exists() {
        return None;
    }
    let root = p.parent()?.parent()?;
    latest_versioned_exe(root, p.file_name()?).map(|f| f.to_string_lossy().to_string())
}

fn effective_target(target: &str, args: &str) -> String {
    if target.to_lowercase().ends_with("\\update.exe") && args.to_lowercase().contains("--processstart") {
        let exe_name = args
            .split_whitespace()
            .skip_while(|a| !a.eq_ignore_ascii_case("--processStart"))
            .nth(1)
            .map(|s| s.trim_matches('"').to_string());
        if let (Some(exe_name), Some(root)) = (exe_name, Path::new(target).parent()) {
            if let Some(found) = latest_versioned_exe(root, std::ffi::OsStr::new(&exe_name)) {
                return found.to_string_lossy().to_string();
            }
        }
    }
    target.to_string()
}

fn is_explorer_pin(lnk: &Path) -> bool {
    let needle: Vec<u8> = "Microsoft.Windows.Explorer".encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
    std::fs::read(lnk).ok().is_some_and(|b| find_bytes(&b, &needle).is_some())
}

fn is_package_aumid(token: &str) -> bool {
    let Some((family, app)) = token.split_once('!') else { return false };
    let Some((_, hash)) = family.rsplit_once('_') else { return false };
    hash.len() == 13
        && hash.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
        && !app.is_empty()
        && !app.contains('!')
}

// Store apps pinned to the taskbar have no shortcut file, only an entry in the Taskband blob
fn store_pins(blob: &[u8]) -> Vec<(usize, String)> {
    let mut found: Vec<(usize, String)> = Vec::new();
    for parity in 0..2 {
        let mut token = String::new();
        let mut start = 0usize;
        let flush = |token: &mut String, start: usize, found: &mut Vec<(usize, String)>| {
            if is_package_aumid(token) && !found.iter().any(|(_, t)| t.eq_ignore_ascii_case(token)) {
                found.push((start, token.clone()));
            }
            token.clear();
        };
        let mut i = parity;
        while i + 1 < blob.len() {
            let unit = u16::from_le_bytes([blob[i], blob[i + 1]]);
            match char::from_u32(unit as u32) {
                Some(c) if c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-' | '!') => {
                    if token.is_empty() { start = i; }
                    token.push(c);
                }
                _ => flush(&mut token, start, &mut found),
            }
            i += 2;
        }
        flush(&mut token, start, &mut found);
    }
    found
}

unsafe fn store_display_name(aumid: &str) -> Option<String> {
    use windows::Win32::UI::Shell::{IShellItem, SHCreateItemFromParsingName, SIGDN_NORMALDISPLAY};
    let wide: Vec<u16> = format!("shell:AppsFolder\\{aumid}").encode_utf16().chain(std::iter::once(0)).collect();
    let item: IShellItem = SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None).ok()?;
    let name = item.GetDisplayName(SIGDN_NORMALDISPLAY).ok()?;
    let text = String::from_utf16_lossy(PCWSTR(name.0).as_wide());
    CoTaskMemFree(Some(name.0 as *const _));
    (!text.trim().is_empty()).then_some(text)
}

/// The shell's display name for an app id, cached, or `fallback`.
pub fn shell_app_name(aumid: &str, fallback: &str) -> String {
    use std::collections::HashMap;
    use std::sync::Mutex;
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_MULTITHREADED};
    static NAMES: OnceLock<Mutex<HashMap<String, Option<String>>>> = OnceLock::new();
    let cache = NAMES.get_or_init(Default::default);
    if let Some(cached) = cache.lock().ok().and_then(|c| c.get(aumid).cloned()) {
        return cached.unwrap_or_else(|| fallback.to_string());
    }
    let resolved = unsafe {
        let com = CoInitializeEx(None, COINIT_MULTITHREADED).is_ok();
        let name = store_display_name(aumid);
        if com { CoUninitialize(); }
        name
    };
    if let Ok(mut c) = cache.lock() {
        c.insert(aumid.to_string(), resolved.clone());
    }
    resolved.unwrap_or_else(|| fallback.to_string())
}

enum Pin {
    Shortcut(PathBuf),
    Store(String),
}

pub fn read_pins() -> Option<Vec<AppInfo>> {
    let mut files = lnk_files();
    let blob = taskband_favorites().unwrap_or_default();
    let stores = store_pins(&blob);
    if files.is_empty() && stores.is_empty() { return None; }

    let mut keyed: Vec<(usize, std::time::SystemTime, Pin)> = files
        .drain(..)
        .map(|p| {
            let file_name = p.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let utf16: Vec<u8> = file_name.encode_utf16().flat_map(|u| u.to_le_bytes()).collect();
            let pos = find_bytes(&blob, &utf16).unwrap_or(usize::MAX);
            let created = std::fs::metadata(&p).and_then(|m| m.created()).unwrap_or(std::time::UNIX_EPOCH);
            (pos, created, Pin::Shortcut(p))
        })
        .collect();
    for (pos, aumid) in stores {
        keyed.push((pos, std::time::UNIX_EPOCH, Pin::Store(aumid)));
    }
    keyed.sort_by_key(|(pos, created, _)| (*pos, *created));

    let mut apps: Vec<AppInfo> = Vec::new();
    for (_, _, pin) in keyed {
        let lnk = match pin {
            Pin::Shortcut(lnk) => lnk,
            Pin::Store(aumid) => {
                let path = format!("shell:AppsFolder\\{aumid}");
                if apps.iter().any(|a| a.path.eq_ignore_ascii_case(&path)) { continue; }
                let name = unsafe { store_display_name(&aumid) }
                    .unwrap_or_else(|| aumid.split_once('!').map(|(_, a)| a.to_string()).unwrap_or_else(|| aumid.clone()));
                apps.push(AppInfo { name, path, icon: None, is_running: false, hwnd: None, executable: None, all_hwnds: None, args: None });
                continue;
            }
        };
        let name = lnk.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let lnk_str = lnk.to_string_lossy().to_string();

        let (path, executable, args) = if let Some((target, args)) = resolve_shortcut(&lnk_str) {
            let relaunched = effective_target(&target, &args) != target;
            let target = effective_target(&target, &args);
            let exe = Path::new(&target).file_name().map(|s| s.to_string_lossy().to_string());
            let args = (!relaunched && !args.trim().is_empty()).then_some(args);
            (target, exe, args)
        } else if is_explorer_pin(&lnk) {
            let windir = std::env::var("WINDIR").unwrap_or_else(|_| r"C:\Windows".to_string());
            (format!(r"{}\explorer.exe", windir), Some("explorer.exe".to_string()), None)
        } else if let Some(item) = unsafe { store_item_path(&lnk) } {
            (item, None, None)
        } else {
            continue;
        };

        if path.to_lowercase().starts_with("shell:appsfolder") && apps.iter().any(|a| a.path.eq_ignore_ascii_case(&path)) { continue; }
        apps.push(AppInfo { name, path, icon: None, is_running: false, hwnd: None, executable, all_hwnds: None, args });
    }
    Some(apps)
}

fn pin_shortcuts() -> &'static Vec<(String, PathBuf)> {
    static PINS: OnceLock<Vec<(String, PathBuf)>> = OnceLock::new();
    PINS.get_or_init(|| {
        lnk_files()
            .into_iter()
            .filter_map(|lnk| {
                resolve_shortcut(&lnk.to_string_lossy()).map(|(t, args)| (effective_target(&t, &args).to_lowercase(), lnk))
            })
            .collect()
    })
}

fn expand_env(s: &str) -> String {
    let mut out = String::new();
    let mut rest = s;
    while let Some(start) = rest.find('%') {
        out.push_str(&rest[..start]);
        let after = &rest[start + 1..];
        match after.find('%') {
            Some(end) => {
                out.push_str(&std::env::var(&after[..end]).unwrap_or_default());
                rest = &after[end + 1..];
            }
            None => { out.push_str(&rest[start..]); rest = ""; break; }
        }
    }
    out.push_str(rest);
    out
}

unsafe fn shortcut_custom_icon(lnk: &Path) -> Option<String> {
    let shell_link: IShellLinkW = CoCreateInstance(&ShellLink, None, CLSCTX_ALL).ok()?;
    let persist: IPersistFile = shell_link.cast().ok()?;
    let wide: Vec<u16> = lnk.to_string_lossy().encode_utf16().chain(std::iter::once(0)).collect();
    persist.Load(PCWSTR(wide.as_ptr()), STGM(0)).ok()?;

    let mut buf = [0u16; 260];
    let mut index = 0i32;
    shell_link.GetIconLocation(&mut buf, &mut index).ok()?;
    let loc = String::from_utf16_lossy(&buf).trim_matches(char::from(0)).to_string();
    if loc.trim().is_empty() { return None; }
    let loc = expand_env(&loc);
    if !Path::new(&loc).exists() { return None; }

    let loc_w: Vec<u16> = loc.encode_utf16().chain(std::iter::once(0)).collect();
    let mut large = windows::Win32::UI::WindowsAndMessaging::HICON::default();
    let n = ExtractIconExW(PCWSTR(loc_w.as_ptr()), index, Some(&mut large), None, 1);
    if n == 0 || large.is_invalid() { return None; }
    let icon = icon_to_base64(large);
    let _ = DestroyIcon(large);
    icon
}

pub fn icon_for_named_pin(target: &str, name: &str) -> Option<String> {
    let lower = target.to_lowercase();
    let (_, lnk) = pin_shortcuts().iter().find(|(t, lnk)| {
        *t == lower && lnk.file_stem().is_some_and(|stem| stem.to_string_lossy().eq_ignore_ascii_case(name))
    })?;
    unsafe { shortcut_custom_icon(lnk) }
}

pub fn icon_for_target(target: &str) -> Option<String> {
    if target.to_lowercase().starts_with("shell:") { return None; }
    let lower = target.to_lowercase();
    let (_, lnk) = pin_shortcuts().iter().find(|(t, _)| *t == lower)?;
    unsafe { shortcut_custom_icon(lnk) }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn utf16(s: &str) -> Vec<u8> {
        s.encode_utf16().flat_map(|u| u.to_le_bytes()).collect()
    }

    #[test]
    fn finds_store_pins_at_either_alignment() {
        let mut blob = vec![1u8, 2, 3];
        blob.extend(utf16("Claude_pzs8sxrjxfjjc!Claude"));
        blob.extend([0, 0, 9]);
        blob.extend(utf16("com.squirrel.Discord.Discord"));
        blob.extend([0, 0]);
        blob.extend(utf16("Claude_3.6556.1.0_x64__pzs8sxrjxfjjc"));
        let found: Vec<String> = store_pins(&blob).into_iter().map(|(_, t)| t).collect();
        assert_eq!(found, vec!["Claude_pzs8sxrjxfjjc!Claude".to_string()]);
    }

    fn app_tree(folders: &[&str], exe: &str) -> PathBuf {
        let root = std::env::temp_dir().join(format!("nectar-vers-{}", folders.join("-")));
        let _ = std::fs::remove_dir_all(&root);
        for f in folders {
            std::fs::create_dir_all(root.join(f)).unwrap();
            std::fs::write(root.join(f).join(exe), b"").unwrap();
        }
        root
    }

    #[test]
    fn newest_version_wins_numerically() {
        let root = app_tree(&["app-1.0.9", "app-1.0.10"], "a.exe");
        let found = latest_versioned_exe(&root, std::ffi::OsStr::new("a.exe")).unwrap();
        assert!(found.to_string_lossy().contains("app-1.0.10"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn bare_version_folders_resolve() {
        let root = app_tree(&["9.1.0.0", "157.1.99.57", "Dictionaries"], "msedge.exe");
        let found = latest_versioned_exe(&root, std::ffi::OsStr::new("msedge.exe")).unwrap();
        assert!(found.to_string_lossy().contains("157.1.99.57"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn current_folder_is_preferred() {
        let root = app_tree(&["current", "app-9.9.9"], "a.exe");
        let found = latest_versioned_exe(&root, std::ffi::OsStr::new("a.exe")).unwrap();
        assert!(found.to_string_lossy().contains("current"));
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn stale_path_resolves_to_newest_build() {
        let root = app_tree(&["app-1.0.9", "app-1.0.10"], "a.exe");
        let stale = root.join("app-1.0.8").join("a.exe");
        let resolved = resolve_stale_exe(&stale.to_string_lossy()).unwrap();
        assert!(resolved.contains("app-1.0.10"));
        assert!(resolve_stale_exe(&root.join("app-1.0.9").join("a.exe").to_string_lossy()).is_none());
        let _ = std::fs::remove_dir_all(&root);
    }
}

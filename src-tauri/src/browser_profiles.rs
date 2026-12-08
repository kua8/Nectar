use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::SystemTime;

pub struct Profile {
    pub dir: String,
    pub name: String,
    pub folder: PathBuf,
}

type Names = Vec<(String, String)>;
static CACHE: Mutex<Option<HashMap<PathBuf, (SystemTime, Names)>>> = Mutex::new(None);

fn user_data_dir(exe_path: &str) -> Option<PathBuf> {
    let exe = exe_path.to_lowercase();
    let relative = match exe.rsplit(['\\', '/']).next()? {
        "chrome.exe" => r"Google\Chrome\User Data",
        "msedge.exe" => r"Microsoft\Edge\User Data",
        "brave.exe" => r"BraveSoftware\Brave-Browser\User Data",
        _ => return None,
    };
    Some(PathBuf::from(std::env::var_os("LOCALAPPDATA")?).join(relative))
}

/// "Chrome.UserData.Profile1" gives "Profile1". The default profile has no suffix.
fn profile_key(aumid: &str) -> Option<&str> {
    let (_, key) = aumid.split_once(".UserData.")?;
    (!key.is_empty() && !key.contains(['.', '!', '_']) && !key.eq_ignore_ascii_case("Default")).then_some(key)
}

fn parse_names(local_state: &str) -> Names {
    let Ok(json) = serde_json::from_str::<serde_json::Value>(local_state) else { return Vec::new() };
    let Some(cache) = json["profile"]["info_cache"].as_object() else { return Vec::new() };
    cache.iter().map(|(dir, info)| (dir.clone(), info["name"].as_str().unwrap_or(dir).to_string())).collect()
}

fn names(user_data: &Path) -> Names {
    let file = user_data.join("Local State");
    let Ok(modified) = std::fs::metadata(&file).and_then(|m| m.modified()) else { return Vec::new() };
    let mut cache = CACHE.lock().unwrap_or_else(|e| e.into_inner());
    let cache = cache.get_or_insert_with(HashMap::new);
    if let Some((stamp, names)) = cache.get(&file) {
        if *stamp == modified {
            return names.clone();
        }
    }
    let names = std::fs::read_to_string(&file).map(|s| parse_names(&s)).unwrap_or_default();
    cache.insert(file, (modified, names.clone()));
    names
}

fn find(names: Names, key: &str) -> Option<(String, String)> {
    names.into_iter().find(|(dir, _)| dir.replace(' ', "").eq_ignore_ascii_case(key))
}

pub fn from_aumid(exe_path: &str, aumid: &str) -> Option<Profile> {
    let key = profile_key(aumid)?;
    let user_data = user_data_dir(exe_path)?;
    let (dir, name) = find(names(&user_data), key)?;
    let folder = user_data.join(&dir);
    Some(Profile { dir, name, folder })
}

/// The browser's own badged icon for a profile, as a data URL.
pub fn icon(profile: &Profile) -> Option<String> {
    use base64::Engine;
    let ico = std::fs::read_dir(&profile.folder)
        .ok()?
        .flatten()
        .map(|entry| entry.path())
        .find(|path| path.file_name().and_then(|n| n.to_str()).is_some_and(|n| n.ends_with(" Profile.ico")))?;
    let data = std::fs::read(ico).ok()?;
    Some(format!("data:image/x-icon;base64,{}", base64::engine::general_purpose::STANDARD.encode(data)))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_profile_from_the_window_id() {
        assert_eq!(profile_key("Chrome.UserData.Profile1"), Some("Profile1"));
        assert_eq!(profile_key("MSEdge.UserData.Profile12"), Some("Profile12"));
        assert_eq!(profile_key("Chrome"), None);
        assert_eq!(profile_key("Chrome.UserData.Default"), None);
        assert_eq!(profile_key("Chrome._crx_abc.UserData.Profile1.extra"), None);
    }

    #[test]
    fn matches_the_profile_folder_without_spaces() {
        let names = parse_names(r#"{"profile":{"info_cache":{"Default":{"name":"Me"},"Profile 1":{"name":"Work"}}}}"#);
        assert_eq!(find(names, "Profile1"), Some(("Profile 1".to_string(), "Work".to_string())));
    }
}

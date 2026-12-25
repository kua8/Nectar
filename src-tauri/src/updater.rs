use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_updater::{UpdaterBuilder, UpdaterExt};

/// Minimum time between background update checks. Manual checks bypass this.
const CHECK_INTERVAL_SECS: i64 = 24 * 60 * 60;
/// Network timeout for a single manifest request.
const CHECK_TIMEOUT_SECS: u64 = 10;
/// A release must be at least this old before auto-update installs it, so a
/// broken release cannot reach everyone within minutes of being published.
const MIN_AUTO_INSTALL_AGE_SECS: i64 = 24 * 60 * 60;
const STATE_FILE: &str = "update-state.json";
const RELEASES_API: &str = "https://api.github.com/repos/sonder-studio/Nectar/releases?per_page=10";

/// Serializes manifest requests so concurrent callers share a single network hit.
static CHECK_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static UPDATE_BUSY: AtomicBool = AtomicBool::new(false);
static LAST_CHECK: Mutex<Option<UpdateCheckResult>> = Mutex::new(None);

#[derive(Clone, Default, Serialize)]
pub struct UpdateCheckResult {
    pub available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub version: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub date: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub body: Option<String>,
}

#[derive(Default, Serialize, Deserialize)]
struct PersistedUpdateState {
    last_check: i64,
    app_version: String,
    version: String,
    date: String,
    #[serde(default)]
    channel: String,
}

fn prerelease_channel(app: &AppHandle) -> bool {
    crate::utils::get_setting_str(app, "nectar-update-channel").as_deref() == Some("prerelease")
}

fn channel_name(app: &AppHandle) -> &'static str {
    if prerelease_channel(app) { "prerelease" } else { "stable" }
}

/// Manifest of the newest release, pre-releases included (GitHub's `latest` skips them).
async fn newest_release_manifest() -> Option<tauri::Url> {
    let client = reqwest::Client::builder()
        .user_agent("Nectar")
        .timeout(Duration::from_secs(CHECK_TIMEOUT_SECS))
        .build()
        .ok()?;
    let body = client.get(RELEASES_API).send().await.ok()?.text().await.ok()?;
    let releases: Vec<serde_json::Value> = serde_json::from_str(&body).ok()?;
    releases
        .iter()
        .filter(|release| release["draft"] != true)
        .find_map(|release| {
            release["assets"].as_array()?.iter().find_map(|asset| {
                (asset["name"] == "latest.json")
                    .then(|| asset["browser_download_url"].as_str())
                    .flatten()
                    .and_then(|url| url.parse().ok())
            })
        })
}

/// Updater for the chosen channel, falling back to stable if the release list cannot be read.
async fn channel_updater(app: &AppHandle) -> UpdaterBuilder {
    let builder = app.updater_builder();
    if !prerelease_channel(app) {
        return builder;
    }
    match newest_release_manifest().await {
        Some(url) => builder.endpoints(vec![url]).unwrap_or_else(|_| app.updater_builder()),
        None => builder,
    }
}

fn now_secs() -> i64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

fn state_path(app: &AppHandle) -> Option<PathBuf> {
    app.path()
        .app_config_dir()
        .ok()
        .map(|dir| dir.join(STATE_FILE))
}

fn read_state(app: &AppHandle) -> PersistedUpdateState {
    state_path(app)
        .and_then(|path| std::fs::read_to_string(path).ok())
        .and_then(|content| serde_json::from_str(&content).ok())
        .unwrap_or_default()
}

fn write_state(app: &AppHandle, state: &PersistedUpdateState) {
    if let Some(path) = state_path(app) {
        if let Some(parent) = path.parent() {
            let _ = std::fs::create_dir_all(parent);
        }
        if let Ok(content) = serde_json::to_string(state) {
            let _ = std::fs::write(path, content);
        }
    }
}

fn result_from_state(state: &PersistedUpdateState) -> UpdateCheckResult {
    if state.version.is_empty() {
        return UpdateCheckResult::default();
    }
    UpdateCheckResult {
        available: true,
        version: Some(state.version.clone()),
        date: (!state.date.is_empty()).then(|| state.date.clone()),
        body: None,
    }
}

/// The saved update, unless it was found by an older version (it may be the one running now).
fn saved_update(state: &PersistedUpdateState, running: &str) -> UpdateCheckResult {
    if state.app_version == running { result_from_state(state) } else { UpdateCheckResult::default() }
}

/// Returns a cached result only when the last check is recent and was made
/// against the version currently running (so updating invalidates the cache).
fn cached_result(app: &AppHandle) -> Option<UpdateCheckResult> {
    let state = read_state(app);
    if state.last_check == 0 || now_secs() - state.last_check >= CHECK_INTERVAL_SECS {
        return None;
    }
    if state.app_version != app.package_info().version.to_string() || state.channel != channel_name(app) {
        return None;
    }
    Some(result_from_state(&state))
}

pub fn release_is_old_enough(result: &UpdateCheckResult) -> bool {
    match result.date.as_deref().and_then(parse_rfc3339_utc) {
        Some(published) => now_secs() - published >= MIN_AUTO_INSTALL_AGE_SECS,
        None => false,
    }
}

/// Checks for an update at most once per `CHECK_INTERVAL_SECS` unless `force`
/// is set. Development builds skip the automatic network check because their
/// version never tracks releases; manual checks still work.
pub async fn check(app: &AppHandle, force: bool) -> Result<UpdateCheckResult, String> {
    if !force {
        if let Some(cached) = cached_result(app) {
            return Ok(cached);
        }
        #[cfg(debug_assertions)]
        {
            return Ok(UpdateCheckResult::default());
        }
    }

    let _guard = CHECK_LOCK.lock().await;

    // Another caller may have completed a check while we waited for the lock.
    if !force {
        if let Some(cached) = cached_result(app) {
            return Ok(cached);
        }
    }

    let updater = channel_updater(app).await.build().map_err(|e| e.to_string())?;
    let update = tokio::time::timeout(Duration::from_secs(CHECK_TIMEOUT_SECS), updater.check())
        .await
        .map_err(|_| "update check timed out".to_string())?
        .map_err(|e| e.to_string())?;

    let result = match &update {
        Some(update) => UpdateCheckResult {
            available: true,
            version: Some(update.version.clone()),
            date: update
                .raw_json
                .get("pub_date")
                .and_then(|value| value.as_str())
                .map(str::to_string),
            body: update.body.clone(),
        },
        None => UpdateCheckResult::default(),
    };

    write_state(
        app,
        &PersistedUpdateState {
            last_check: now_secs(),
            app_version: app.package_info().version.to_string(),
            version: result.version.clone().unwrap_or_default(),
            date: result.date.clone().unwrap_or_default(),
            channel: channel_name(app).to_string(),
        },
    );
    if let Ok(mut cached) = LAST_CHECK.lock() {
        *cached = Some(result.clone());
    }
    Ok(result)
}

/// Downloads and installs the available update. On Windows the updater plugin
/// launches the NSIS installer and terminates this process, which then
/// relaunches the app; on other platforms this returns after restarting.
pub async fn install(app: &AppHandle) -> Result<(), String> {
    if !is_installed_copy() {
        crate::diagnostics::log("update: this copy is not installed (portable or development build), opening the release page instead of running the installer");
        let _ = tauri_plugin_opener::open_url(RELEASES_PAGE, None::<&str>);
        let _ = app.emit("auto-update-status", serde_json::json!({ "status": "done" }));
        return Ok(());
    }
    if UPDATE_BUSY.swap(true, Ordering::SeqCst) {
        return Err("an update is already in progress".to_string());
    }
    let result = install_inner(app).await;
    UPDATE_BUSY.store(false, Ordering::SeqCst);
    if let Err(e) = &result {
        crate::diagnostics::log(&format!("update install failed: {e}"));
    }
    result
}

const RELEASES_PAGE: &str = "https://github.com/sonder-studio/Nectar/releases/latest";

fn is_installed_copy() -> bool {
    std::env::current_exe()
        .ok()
        .and_then(|p| p.parent().map(PathBuf::from))
        .is_some_and(|dir| crate::uninstall_registry::install_scope(&dir).is_some())
}

fn installer_scope_args() -> Vec<String> {
    let Some(dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(PathBuf::from)) else { return Vec::new() };
    let Some(all_users) = crate::uninstall_registry::install_scope(&dir) else { return Vec::new() };
    vec![
        if all_users { "/ALLUSERS" } else { "/CURRENTUSER" }.to_string(),
        format!("/D={}", dir.display()),
    ]
}

fn install_needs_unavailable_elevation() -> bool {
    let Some(dir) = std::env::current_exe().ok().and_then(|p| p.parent().map(PathBuf::from)) else { return false };
    crate::uninstall_registry::install_scope(&dir) == Some(true) && !crate::native_uninstall::is_elevated()
}

async fn install_inner(app: &AppHandle) -> Result<(), String> {
    // Hold the check lock so a concurrent check cannot mutate state mid-install.
    let _guard = CHECK_LOCK.lock().await;

    let hook_handle = app.clone();
    let updater = channel_updater(app)
        .await
        .installer_args(installer_scope_args())
        .on_before_exit(move || {
            crate::state::SHUTTING_DOWN.store(true, Ordering::Relaxed);
            let _ = hook_handle.emit("auto-update-status", serde_json::json!({ "status": "installing" }));
            hook_handle.cleanup_before_exit();
        })
        .build()
        .map_err(|e| e.to_string())?;

    let update = updater
        .check()
        .await
        .map_err(|e| e.to_string())?
        .ok_or_else(|| "no update available".to_string())?;

    let _ = app.emit("auto-update-status", serde_json::json!({ "status": "downloading", "progress": 0 }));

    let progress_handle = app.clone();
    let downloaded = Arc::new(AtomicU64::new(0));
    let downloaded_cb = downloaded.clone();
    update
        .download_and_install(
            move |chunk_len, total| {
                let current = downloaded_cb.fetch_add(chunk_len as u64, Ordering::Relaxed) + chunk_len as u64;
                if let Some(total) = total {
                    if total > 0 {
                        let progress = (current.saturating_mul(100) / total) as u32;
                        let _ = progress_handle.emit(
                            "auto-update-status",
                            serde_json::json!({ "status": "downloading", "progress": progress }),
                        );
                    }
                }
            },
            || {},
        )
        .await
        .map_err(|e| e.to_string())?;

    // Windows: `download_and_install` launches the installer and exits inside
    // the plugin, so this is only reached on other platforms.
    #[cfg(not(windows))]
    {
        let _ = app.emit("auto-update-status", serde_json::json!({ "status": "done" }));
        app.restart()
    }

    #[cfg(windows)]
    Ok(())
}

/// Auto-install only happens this soon after start, so it never interrupts someone mid-session.
const STARTUP_WINDOW: Duration = Duration::from_secs(120);

/// Wi-Fi is often not up yet when Windows starts Nectar, so early failures are retried quickly.
fn retry_delay(since_start: Duration) -> Duration {
    if since_start < STARTUP_WINDOW { Duration::from_secs(10) } else { Duration::from_secs(15 * 60) }
}

/// Checks at startup and then keeps the update badge current while Nectar stays open.
pub async fn run_update_checks(app: AppHandle) {
    let started = std::time::Instant::now();
    let auto_update = crate::utils::get_setting_str(&app, "nectar-auto-update").as_deref() == Some("true");
    if auto_update {
        let _ = app.emit("auto-update-status", serde_json::json!({ "status": "checking" }));
    }

    let mut announced: Option<UpdateCheckResult> = None;
    let mut may_install = auto_update;
    let mut overlay_shown = auto_update;
    loop {
        let mut result = check(&app, false).await;
        // A cached answer says nothing about the network, and its release may have been replaced.
        if may_install && result.as_ref().is_ok_and(|r| r.available) {
            result = check(&app, true).await;
        }
        let wait = match &result {
            Ok(found) => {
                if announced.as_ref().map(|a| &a.version) != Some(&found.version) {
                    let _ = app.emit("update-available", found);
                    announced = Some(found.clone());
                }
                if may_install && started.elapsed() < STARTUP_WINDOW {
                    overlay_shown = true;
                    auto_install(&app, found).await;
                }
                may_install = false;
                Duration::from_secs(60 * 60)
            }
            Err(_) => retry_delay(started.elapsed()),
        };
        if std::mem::take(&mut overlay_shown) {
            let _ = app.emit("auto-update-status", serde_json::json!({ "status": "done" }));
        }
        tokio::time::sleep(wait).await;
    }
}

async fn auto_install(app: &AppHandle, found: &UpdateCheckResult) {
    if !found.available || !(prerelease_channel(app) || release_is_old_enough(found)) {
        return;
    }
    if crate::state::CURRENT_FOREGROUND_FULLSCREEN.load(Ordering::Relaxed) {
        crate::diagnostics::log("auto-update: a fullscreen app is open; leaving update available");
    } else if !is_installed_copy() {
        crate::diagnostics::log("auto-update: skipping silent install, this copy is not installed (portable or development build); leaving update available");
    } else if install_needs_unavailable_elevation() {
        crate::diagnostics::log("auto-update: skipping silent install, all-users install needs elevation this process doesn't have; leaving update available for manual install");
    } else {
        // On Windows a successful install never returns: the installer exits the process.
        let _ = install(app).await;
    }
}

#[tauri::command]
pub async fn check_for_updates(app: AppHandle, force: bool) -> Result<UpdateCheckResult, String> {
    let result = check(&app, force).await?;
    let _ = app.emit("update-available", &result);
    Ok(result)
}

#[tauri::command]
pub async fn install_update(app: AppHandle) -> Result<(), String> {
    install(&app).await
}

#[tauri::command]
pub fn get_update_state(app: AppHandle) -> UpdateCheckResult {
    if let Ok(cached) = LAST_CHECK.lock() {
        if let Some(result) = cached.as_ref() {
            return result.clone();
        }
    }
    saved_update(&read_state(&app), &app.package_info().version.to_string())
}

fn parse_rfc3339_utc(value: &str) -> Option<i64> {
    if value.len() < 20 || !value.ends_with('Z') {
        return None;
    }
    let bytes = value.as_bytes();
    if bytes[4] != b'-' || bytes[7] != b'-' || bytes[10] != b'T' {
        return None;
    }
    let year: i64 = value.get(0..4)?.parse().ok()?;
    let month: i64 = value.get(5..7)?.parse().ok()?;
    let day: i64 = value.get(8..10)?.parse().ok()?;
    let hour: i64 = value.get(11..13)?.parse().ok()?;
    let minute: i64 = value.get(14..16)?.parse().ok()?;
    let second: i64 = value.get(17..19)?.parse().ok()?;
    if !(1..=12).contains(&month) || !(1..=31).contains(&day) || hour > 23 || minute > 59 || second > 60 {
        return None;
    }
    let days = days_from_civil(year, month, day);
    Some(days * 86_400 + hour * 3_600 + minute * 60 + second)
}

/// Howard Hinnant's days-from-civil algorithm.
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = if year >= 0 { year } else { year - 399 } / 400;
    let year_of_era = year - era * 400;
    let shifted_month = if month > 2 { month - 3 } else { month + 9 };
    let day_of_year = (153 * shifted_month + 2) / 5 + day - 1;
    let day_of_era = year_of_era * 365 + year_of_era / 4 - year_of_era / 100 + day_of_year;
    era * 146_097 + day_of_era - 719_468
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_tauri_action_pub_date() {
        assert_eq!(parse_rfc3339_utc("1970-01-01T00:00:00Z"), Some(0));
        assert_eq!(parse_rfc3339_utc("2026-09-13T18:14:46Z"), Some(1_789_323_286));
        assert_eq!(parse_rfc3339_utc("2026-09-13T18:14:46.123Z"), Some(1_789_323_286));
    }

    #[test]
    fn rejects_non_utc_and_malformed_dates() {
        assert_eq!(parse_rfc3339_utc("2026-09-13T18:14:46+02:00"), None);
        assert_eq!(parse_rfc3339_utc("not-a-date"), None);
        assert_eq!(parse_rfc3339_utc("2026-13-40T99:99:99Z"), None);
    }

    #[test]
    fn computes_civil_days() {
        assert_eq!(days_from_civil(1970, 1, 1), 0);
        assert_eq!(days_from_civil(2026, 9, 13), 20_709);
    }

    #[test]
    fn an_update_found_by_the_previous_version_is_not_offered_again() {
        let state = PersistedUpdateState { app_version: "1.14.0".into(), version: "1.15.0".into(), ..Default::default() };
        assert!(saved_update(&state, "1.14.0").available);
        assert!(!saved_update(&state, "1.15.0").available);
    }

    #[test]
    fn failed_checks_are_retried_quickly_only_after_start() {
        assert_eq!(retry_delay(Duration::from_secs(5)), Duration::from_secs(10));
        assert_eq!(retry_delay(Duration::from_secs(600)), Duration::from_secs(900));
    }
}

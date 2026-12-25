use std::collections::HashMap;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicI64, Ordering};
use std::time::Duration;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

const CACHE_FILE: &str = "calendar_cache.json";
const DEFAULT_INTERVAL_MIN: i64 = 15;
const MIN_INTERVAL_MIN: i64 = 5;
pub const ACCOUNT_KEY: &str = "account";
pub const LOOKBACK_DAYS: i64 = 35;
pub const LOOKAHEAD_DAYS: i64 = 95;

static STORE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());
static SYNCING: AtomicBool = AtomicBool::new(false);
static LAST_ATTEMPT_MS: AtomicI64 = AtomicI64::new(0);

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalEvent {
    pub uid: String,
    pub calendar: String,
    pub color: Option<String>,
    pub title: String,
    pub location: Option<String>,
    pub all_day: bool,
    pub start: i64,
    pub end: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CalInfo {
    pub name: String,
    pub color: Option<String>,
}

#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SourceData {
    pub synced_at: Option<i64>,
    pub error: Option<String>,
    #[serde(default)]
    pub calendars: Vec<CalInfo>,
    #[serde(default)]
    pub events: Vec<CalEvent>,
}

#[derive(Default, Serialize, Deserialize)]
struct Store {
    #[serde(default)]
    sources: HashMap<String, SourceData>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
    pub id: String,
    pub host: String,
    pub username: String,
    pub names: Vec<CalInfo>,
    pub calendars: usize,
    pub events: usize,
    pub synced_at: Option<i64>,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LinkView {
    pub id: String,
    pub name: String,
    pub provider: String,
    pub events: usize,
    pub synced_at: Option<i64>,
    pub error: Option<String>,
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CalendarState {
    pub connected: bool,
    pub synced_at: Option<i64>,
    pub accounts: Vec<AccountView>,
    pub links: Vec<LinkView>,
    pub calendars: Vec<CalInfo>,
    pub events: Vec<CalEvent>,
}

pub fn now_ms() -> i64 {
    crate::utils::get_now_ms()
}

pub fn link_key(id: &str) -> String {
    format!("ics:{}", id)
}

fn cache_path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|p| p.join(CACHE_FILE))
}

fn read_store(app: &AppHandle) -> Store {
    cache_path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write_store(app: &AppHandle, store: &Store) {
    let Some(path) = cache_path(app) else { return };
    if let Some(parent) = path.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    if let Ok(json) = serde_json::to_string(store) {
        let _ = crate::utils::write_whole(&path, &json);
    }
}

fn interval_minutes(app: &AppHandle) -> i64 {
    crate::utils::get_setting_str(app, "nectar-caldav-interval")
        .and_then(|s| s.parse::<i64>().ok())
        .unwrap_or(DEFAULT_INTERVAL_MIN)
        .max(MIN_INTERVAL_MIN)
}

fn state_from(app: &AppHandle, store: &Store) -> CalendarState {
    let mut events: Vec<CalEvent> = Vec::new();
    let mut calendars: Vec<CalInfo> = Vec::new();
    let mut latest: Option<i64> = None;
    let mut note = |synced: Option<i64>| latest = latest.max(synced);

    let accounts = crate::caldav::list_accounts(app)
        .into_iter()
        .map(|account| {
            let data = store.sources.get(&account.id).cloned().unwrap_or_default();
            events.extend(data.events.iter().cloned());
            calendars.extend(data.calendars.iter().cloned());
            note(data.synced_at);
            AccountView {
                host: account.host(),
                id: account.id,
                username: account.username,
                names: data.calendars.clone(),
                calendars: data.calendars.len(),
                events: data.events.len(),
                synced_at: data.synced_at,
                error: data.error,
            }
        })
        .collect::<Vec<_>>();

    let links = crate::ics::list_links(app)
        .into_iter()
        .map(|meta| {
            let data = store.sources.get(&link_key(&meta.id)).cloned().unwrap_or_default();
            events.extend(data.events.iter().cloned());
            calendars.push(CalInfo { name: meta.name.clone(), color: Some(crate::ics::color_for(&meta.id)) });
            note(data.synced_at);
            LinkView {
                id: meta.id,
                name: meta.name,
                provider: meta.provider,
                events: data.events.len(),
                synced_at: data.synced_at,
                error: data.error,
            }
        })
        .collect::<Vec<_>>();

    let local = crate::local_calendar::cal_events(app);
    let has_local = !local.is_empty();
    if has_local {
        events.extend(local);
        calendars.push(crate::local_calendar::calendar_info());
    }

    events.sort_by_key(|e| e.start);
    CalendarState {
        connected: !accounts.is_empty() || !links.is_empty() || has_local,
        synced_at: latest,
        accounts,
        links,
        calendars,
        events,
    }
}

pub fn current_state(app: &AppHandle) -> CalendarState {
    state_from(app, &read_store(app))
}

pub fn emit_state(app: &AppHandle) -> CalendarState {
    let state = current_state(app);
    let _ = app.emit("caldav-updated", &state);
    state
}

pub fn put_source(app: &AppHandle, key: &str, data: SourceData) {
    let _guard = STORE_LOCK.lock();
    let mut store = read_store(app);
    store.sources.insert(key.to_string(), data);
    write_store(app, &store);
}

pub fn drop_source(app: &AppHandle, key: &str) {
    let _guard = STORE_LOCK.lock();
    let mut store = read_store(app);
    if store.sources.remove(key).is_some() {
        write_store(app, &store);
    }
}

type Fetched = Result<(Vec<CalInfo>, Vec<CalEvent>), String>;

/// Adds a sync's results to what is saved now: a calendar can be added or removed while it runs.
fn merge(store: &mut Store, results: Vec<(String, Fetched)>, wanted: &[String], started: i64) {
    for (key, result) in results {
        let newer = store.sources.get(&key).is_some_and(|s| s.synced_at > Some(started));
        if !(newer && result.is_err()) {
            record(store, key, result);
        }
    }
    store.sources.retain(|key, _| wanted.contains(key));
}

fn record(store: &mut Store, key: String, result: Fetched) {
    let entry = store.sources.entry(key).or_default();
    match result {
        Ok((calendars, events)) => {
            entry.calendars = calendars;
            entry.events = events;
            entry.synced_at = Some(now_ms());
            entry.error = None;
        }
        Err(e) => entry.error = Some(e),
    }
}

async fn sync(app: &AppHandle, background: bool) -> Result<CalendarState, String> {
    let accounts = crate::caldav::list_accounts(app);
    let links = crate::ics::list_links(app);
    if accounts.is_empty() && links.is_empty() {
        return Err("Connect a calendar account or add a calendar link first.".to_string());
    }
    if SYNCING.swap(true, Ordering::SeqCst) {
        return Err("A sync is already running.".to_string());
    }
    let started = now_ms();
    LAST_ATTEMPT_MS.store(started, Ordering::Relaxed);

    let store = read_store(app);
    let mut results = Vec::new();

    for account in &accounts {
        let Some(creds) = crate::caldav::stored_credentials(account) else { continue };
        let auth_failed = store
            .sources
            .get(&account.id)
            .and_then(|s| s.error.as_deref())
            == Some(crate::caldav::AUTH_ERROR);
        if !(background && auth_failed) {
            let result = crate::caldav::fetch_all(&creds).await;
            results.push((account.id.clone(), result));
        }
    }

    for link in &links {
        let result = crate::ics::fetch_link(app, link).await.map(|events| (Vec::new(), events));
        results.push((link_key(&link.id), result));
    }

    let wanted: Vec<String> = crate::caldav::list_accounts(app)
        .into_iter()
        .map(|a| a.id)
        .chain(crate::ics::list_links(app).iter().map(|l| link_key(&l.id)))
        .collect();
    let store = {
        let _guard = STORE_LOCK.lock();
        let mut store = read_store(app);
        merge(&mut store, results, &wanted, started);
        write_store(app, &store);
        store
    };
    SYNCING.store(false, Ordering::SeqCst);
    let state = state_from(app, &store);
    let _ = app.emit("caldav-updated", &state);
    Ok(state)
}

/// True when no source reported an error on the last sync.
fn last_sync_clean(app: &AppHandle) -> bool {
    read_store(app).sources.values().all(|s| s.error.is_none())
}

pub fn start_background_sync(app: AppHandle) {
    tauri::async_runtime::spawn(async move {
        // After a restart or crash, sync right away instead of waiting out the interval.
        // The network may not be back yet, so retry a few times until a sync comes through clean.
        if crate::state::RELAUNCHED.load(Ordering::Relaxed) {
            tokio::time::sleep(Duration::from_secs(5)).await;
            for _ in 0..6 {
                let has_source = !crate::caldav::list_accounts(&app).is_empty() || !crate::ics::list_links(&app).is_empty();
                if !has_source {
                    break;
                }
                let _ = sync(&app, true).await;
                if last_sync_clean(&app) {
                    break;
                }
                tokio::time::sleep(Duration::from_secs(30)).await;
            }
        }
        tokio::time::sleep(Duration::from_secs(20)).await;
        loop {
            let has_source = !crate::caldav::list_accounts(&app).is_empty() || !crate::ics::list_links(&app).is_empty();
            if has_source {
                let store = read_store(&app);
                let last = store
                    .sources
                    .values()
                    .filter_map(|s| s.synced_at)
                    .max()
                    .unwrap_or(0)
                    .max(LAST_ATTEMPT_MS.load(Ordering::Relaxed));
                if now_ms() - last >= interval_minutes(&app) * 60_000 {
                    let _ = sync(&app, true).await;
                }
            }
            tokio::time::sleep(Duration::from_secs(60)).await;
        }
    });
}

#[tauri::command]
pub async fn caldav_sync_now(app: AppHandle) -> Result<CalendarState, String> {
    sync(&app, false).await
}

#[tauri::command]
pub fn caldav_get_cache(app: AppHandle) -> CalendarState {
    current_state(&app)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_calendar_added_during_a_sync_is_kept() {
        let saved = |at| SourceData { synced_at: Some(at), ..Default::default() };
        let mut store = Store::default();
        store.sources.insert("old".into(), saved(50));
        store.sources.insert("added".into(), saved(150));
        store.sources.insert("signed in again".into(), saved(150));
        let results = vec![
            ("old".to_string(), Ok((Vec::new(), Vec::new()))),
            ("removed".to_string(), Ok((Vec::new(), Vec::new()))),
            ("signed in again".to_string(), Err("Login failed".to_string())),
        ];
        let wanted = ["old", "added", "signed in again"].map(String::from);
        merge(&mut store, results, &wanted, 100);
        assert_eq!(store.sources.len(), 3);
        assert_eq!(store.sources["added"].synced_at, Some(150));
        assert!(store.sources["signed in again"].error.is_none());
    }
}

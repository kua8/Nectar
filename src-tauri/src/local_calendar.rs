use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};

use crate::calendar_sync::CalEvent;

const FILE: &str = "local_calendar.json";
pub const CALENDAR_NAME: &str = "Nectar";
const CALENDAR_COLOR: &str = "#f5a524";

static LOCK: Mutex<()> = Mutex::new(());
static COUNTER: AtomicU64 = AtomicU64::new(0);

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LocalEvent {
    #[serde(default)]
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub location: Option<String>,
    #[serde(default)]
    pub all_day: bool,
    pub start: i64,
    pub end: i64,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Todo {
    #[serde(default)]
    pub id: String,
    pub text: String,
    #[serde(default)]
    pub done: bool,
    #[serde(default)]
    pub due: Option<i64>,
    #[serde(default)]
    pub created_at: i64,
}

#[derive(Default, Serialize, Deserialize)]
struct Store {
    #[serde(default)]
    events: Vec<LocalEvent>,
    #[serde(default)]
    todos: Vec<Todo>,
}

fn path(app: &AppHandle) -> Option<PathBuf> {
    app.path().app_config_dir().ok().map(|p| p.join(FILE))
}

fn read(app: &AppHandle) -> Store {
    path(app)
        .and_then(|p| std::fs::read_to_string(p).ok())
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn write(app: &AppHandle, store: &Store) -> Result<(), String> {
    let p = path(app).ok_or("No config folder")?;
    if let Some(parent) = p.parent() {
        let _ = std::fs::create_dir_all(parent);
    }
    let json = serde_json::to_string(store).map_err(|e| e.to_string())?;
    let tmp = p.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, &p).map_err(|e| e.to_string())
}

fn new_id() -> String {
    format!("{:x}{:x}", crate::utils::get_now_ms(), COUNTER.fetch_add(1, Ordering::Relaxed))
}

pub fn calendar_info() -> crate::calendar_sync::CalInfo {
    crate::calendar_sync::CalInfo { name: CALENDAR_NAME.to_string(), color: Some(CALENDAR_COLOR.to_string()) }
}

pub fn cal_events(app: &AppHandle) -> Vec<CalEvent> {
    read(app)
        .events
        .into_iter()
        .map(|e| CalEvent {
            uid: format!("local:{}", e.id),
            calendar: CALENDAR_NAME.to_string(),
            color: Some(CALENDAR_COLOR.to_string()),
            title: e.title,
            location: e.location,
            all_day: e.all_day,
            start: e.start,
            end: e.end,
        })
        .collect()
}

#[tauri::command]
pub fn local_event_save(app: AppHandle, event: LocalEvent) -> Result<(), String> {
    let title = event.title.trim().to_string();
    if title.is_empty() {
        return Err("The event needs a title.".to_string());
    }
    if event.end < event.start {
        return Err("The event ends before it starts.".to_string());
    }
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut store = read(&app);
    let location = event.location.map(|l| l.trim().to_string()).filter(|l| !l.is_empty());
    let saved = LocalEvent { title, location, ..event };
    match store.events.iter_mut().find(|e| !saved.id.is_empty() && e.id == saved.id) {
        Some(existing) => *existing = saved,
        None => store.events.push(LocalEvent { id: new_id(), ..saved }),
    }
    write(&app, &store)?;
    crate::calendar_sync::emit_state(&app);
    Ok(())
}

#[tauri::command]
pub fn local_event_delete(app: AppHandle, id: String) -> Result<(), String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut store = read(&app);
    store.events.retain(|e| e.id != id);
    write(&app, &store)?;
    crate::calendar_sync::emit_state(&app);
    Ok(())
}

#[tauri::command]
pub fn todo_list(app: AppHandle) -> Vec<Todo> {
    read(&app).todos
}

fn save_todos(app: &AppHandle, store: &Store) -> Result<Vec<Todo>, String> {
    write(app, store)?;
    let _ = app.emit("todos-updated", &store.todos);
    Ok(store.todos.clone())
}

#[tauri::command]
pub fn todo_add(app: AppHandle, text: String, due: Option<i64>) -> Result<Vec<Todo>, String> {
    let text = text.trim().to_string();
    if text.is_empty() {
        return Err("The task needs some text.".to_string());
    }
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut store = read(&app);
    store.todos.push(Todo { id: new_id(), text, done: false, due, created_at: crate::utils::get_now_ms() });
    save_todos(&app, &store)
}

#[tauri::command]
pub fn todo_set_done(app: AppHandle, id: String, done: bool) -> Result<Vec<Todo>, String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut store = read(&app);
    if let Some(t) = store.todos.iter_mut().find(|t| t.id == id) {
        t.done = done;
    }
    save_todos(&app, &store)
}

#[tauri::command]
pub fn todo_delete(app: AppHandle, id: String) -> Result<Vec<Todo>, String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut store = read(&app);
    store.todos.retain(|t| t.id != id);
    save_todos(&app, &store)
}

#[tauri::command]
pub fn todo_clear_done(app: AppHandle) -> Result<Vec<Todo>, String> {
    let _guard = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut store = read(&app);
    store.todos.retain(|t| !t.done);
    save_todos(&app, &store)
}

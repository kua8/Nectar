use tauri::menu::{CheckMenuItem, Menu, MenuItem, PredefinedMenuItem, Submenu};
use tauri::{AppHandle, WebviewWindow};

use crate::i18n::tr;

const MODES: [(&str, &str); 3] = [("fixed", "common.fixed"), ("smart", "common.smart"), ("peek", "common.peek")];

#[tauri::command]
pub fn show_notch_menu(window: WebviewWindow, app: AppHandle) -> Result<(), String> {
    let label = window.label().to_string();
    let current = crate::monitors::resolve_mode_for_label(&app, crate::types::WindowKind::Notch, &label);
    let err = |e: tauri::Error| e.to_string();

    let settings = MenuItem::with_id(&app, "nm-settings", tr(&app, "dockmenu.openSettings"), true, None::<&str>).map_err(err)?;
    let calendar = MenuItem::with_id(&app, "nm-calendar", tr(&app, "dockmenu.openCalendar"), true, None::<&str>).map_err(err)?;
    let modes = Submenu::new(&app, tr(&app, "cc.layout.notch-mode"), true).map_err(err)?;
    for (mode, key) in MODES {
        let item = CheckMenuItem::with_id(&app, format!("nm-mode:{label}:{mode}"), tr(&app, key), true, current == mode, None::<&str>).map_err(err)?;
        modes.append(&item).map_err(err)?;
    }
    let restart = MenuItem::with_id(&app, "nm-restart", tr(&app, "general.restart"), true, None::<&str>).map_err(err)?;
    let quit = MenuItem::with_id(&app, "nm-quit", tr(&app, "general.quit"), true, None::<&str>).map_err(err)?;
    let divider = PredefinedMenuItem::separator(&app).map_err(err)?;
    let menu = Menu::with_items(&app, &[&settings, &calendar, &modes, &divider, &restart, &quit]).map_err(err)?;
    window.popup_menu(&menu).map_err(err)
}

pub fn handle(app: &AppHandle, id: &str) {
    match id {
        "nm-settings" => crate::commands::open_settings_window(app.clone()),
        "nm-calendar" => crate::commands::open_calendar_window(app.clone()),
        "nm-restart" => {
            let app = app.clone();
            tauri::async_runtime::spawn(async move { crate::commands::restart_nectar(app).await });
        }
        "nm-quit" => crate::commands::restore_taskbar_and_exit(app),
        _ => {
            let Some(rest) = id.strip_prefix("nm-mode:") else { return };
            if let Some((label, mode)) = rest.rsplit_once(':') {
                let _ = crate::monitors::set_mode_for_label(app, crate::types::WindowKind::Notch, label, mode);
            }
        }
    }
}

use std::collections::HashMap;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use tauri::Emitter;
use windows::Devices::Enumeration::{DeviceInformation, DeviceInformationUpdate, DeviceWatcher};
use windows::Foundation::TypedEventHandler;
use windows::Media::Devices::MediaDevice;

#[derive(Clone, serde::Serialize)]
struct DeviceChange {
    name: String,
    connected: bool,
}

/// Tells the notch when headphones or speakers come or go.
pub fn watch(app: tauri::AppHandle) {
    std::thread::spawn(move || {
        if let Err(e) = start(app) {
            crate::diagnostics::log(&format!("device watcher failed: {e}"));
        }
    });
}

fn start(app: tauri::AppHandle) -> windows::core::Result<()> {
    unsafe {
        let _ = windows::Win32::System::Com::CoInitializeEx(None, windows::Win32::System::Com::COINIT_MULTITHREADED);
    }
    let watcher = DeviceInformation::CreateWatcherAqsFilter(&MediaDevice::GetAudioRenderSelector()?)?;
    let names = Arc::new(Mutex::new(HashMap::<String, String>::new()));
    // Devices already there at start are listed first and are not news.
    let ready = Arc::new(AtomicBool::new(false));

    let (added_names, added_ready, added_app) = (names.clone(), ready.clone(), app.clone());
    watcher.Added(&TypedEventHandler::<DeviceWatcher, DeviceInformation>::new(move |_, info| {
        if let Some(info) = info.as_ref() {
            let (id, name) = (info.Id()?.to_string(), info.Name()?.to_string());
            if let Ok(mut map) = added_names.lock() {
                map.insert(id, name.clone());
            }
            if added_ready.load(Ordering::Relaxed) {
                crate::diagnostics::log(&format!("device connected: {name}"));
                let _ = added_app.emit("device-changed", DeviceChange { name, connected: true });
            }
        }
        Ok(())
    }))?;
    watcher.Removed(&TypedEventHandler::<DeviceWatcher, DeviceInformationUpdate>::new(move |_, update| {
        if let Some(update) = update.as_ref() {
            let id = update.Id()?.to_string();
            if let Some(name) = names.lock().ok().and_then(|mut map| map.remove(&id)) {
                crate::diagnostics::log(&format!("device disconnected: {name}"));
                let _ = app.emit("device-changed", DeviceChange { name, connected: false });
            }
        }
        Ok(())
    }))?;
    // Windows stops reporting changes unless updates are listened for too.
    watcher.Updated(&TypedEventHandler::<DeviceWatcher, DeviceInformationUpdate>::new(|_, _| Ok(())))?;
    watcher.EnumerationCompleted(&TypedEventHandler::new(move |_, _| {
        ready.store(true, Ordering::Relaxed);
        Ok(())
    }))?;
    watcher.Start()?;
    // The watcher lives as long as the app does.
    std::mem::forget(watcher);
    Ok(())
}

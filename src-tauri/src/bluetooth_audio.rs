// Windows connects a paired headset or speaker when its audio driver is asked to reconnect.
use windows::Win32::Media::Audio::{
    eAll, IDeviceTopology, IMMDevice, IMMDeviceEnumerator, MMDeviceEnumerator, DEVICE_STATE, DEVICE_STATEMASK_ALL,
};
use windows::Win32::Media::KernelStreaming::{
    IKsControl, KSIDENTIFIER, KSIDENTIFIER_0, KSIDENTIFIER_0_0, KSPROPERTY_ONESHOT_DISCONNECT,
    KSPROPERTY_ONESHOT_RECONNECT, KSPROPERTY_TYPE_GET, KSPROPSETID_BtAudio,
};
use windows::Win32::System::Com::{CoCreateInstance, CoInitializeEx, CoTaskMemFree, CLSCTX_ALL, COINIT_MULTITHREADED};

use crate::audio_devices::device_name;

/// The driver behind an audio endpoint, when that driver is Bluetooth.
unsafe fn bluetooth_driver(enumerator: &IMMDeviceEnumerator, endpoint: &IMMDevice) -> Option<IKsControl> {
    let topology: IDeviceTopology = endpoint.Activate(CLSCTX_ALL, None).ok()?;
    let raw = topology.GetConnector(0).ok()?.GetDeviceIdConnectedTo().ok()?;
    let is_bluetooth = String::from_utf16_lossy(raw.as_wide()).to_ascii_lowercase().contains("bth");
    let driver = enumerator.GetDevice(windows::core::PCWSTR(raw.0));
    CoTaskMemFree(Some(raw.0 as *const _));
    if !is_bluetooth {
        return None;
    }
    driver.ok()?.Activate(CLSCTX_ALL, None).ok()
}

/// False when no Bluetooth audio endpoint carries this name.
fn set_link(name: &str, connect: bool) -> Result<bool, String> {
    let name = name.to_lowercase();
    unsafe {
        let _ = CoInitializeEx(None, COINIT_MULTITHREADED);
        let enumerator: IMMDeviceEnumerator =
            CoCreateInstance(&MMDeviceEnumerator, None, CLSCTX_ALL).map_err(|e| e.to_string())?;
        let endpoints = enumerator.EnumAudioEndpoints(eAll, DEVICE_STATE(DEVICE_STATEMASK_ALL)).map_err(|e| e.to_string())?;
        let property = KSIDENTIFIER {
            Anonymous: KSIDENTIFIER_0 {
                Anonymous: KSIDENTIFIER_0_0 {
                    Set: KSPROPSETID_BtAudio,
                    Id: if connect { KSPROPERTY_ONESHOT_RECONNECT.0 } else { KSPROPERTY_ONESHOT_DISCONNECT.0 } as u32,
                    Flags: KSPROPERTY_TYPE_GET,
                },
            },
        };
        let mut found = false;
        for i in 0..endpoints.GetCount().map_err(|e| e.to_string())? {
            let Ok(endpoint) = endpoints.Item(i) else { continue };
            if !device_name(&endpoint).to_lowercase().contains(&name) {
                continue;
            }
            let Some(driver) = bluetooth_driver(&enumerator, &endpoint) else { continue };
            let mut returned = 0u32;
            let sent = driver.KsProperty(
                &property,
                std::mem::size_of::<KSIDENTIFIER>() as u32,
                std::ptr::null_mut(),
                0,
                &mut returned,
            );
            found |= sent.is_ok();
        }
        Ok(found)
    }
}

#[tauri::command]
pub async fn bluetooth_set_connected(name: String, connected: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || set_link(&name, connected))
        .await
        .map_err(|e| e.to_string())?
}

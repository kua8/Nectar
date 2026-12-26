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
unsafe fn bluetooth_driver(enumerator: &IMMDeviceEnumerator, endpoint: &IMMDevice) -> Option<(String, IKsControl)> {
    let topology: IDeviceTopology = endpoint.Activate(CLSCTX_ALL, None).ok()?;
    let raw = topology.GetConnector(0).ok()?.GetDeviceIdConnectedTo().ok()?;
    let path = String::from_utf16_lossy(raw.as_wide()).to_ascii_lowercase();
    let driver = enumerator.GetDevice(windows::core::PCWSTR(raw.0));
    CoTaskMemFree(Some(raw.0 as *const _));
    if !path.contains("bth") {
        return None;
    }
    Some((path, driver.ok()?.Activate(CLSCTX_ALL, None).ok()?))
}

/// `Bluetooth#Bluetooth<radio>-41:42:36:29:8b:d8` to `414236298bd8`.
pub fn address_of(id: &str) -> Option<String> {
    let address = id.rsplit('-').next()?.replace(':', "").to_ascii_lowercase();
    is_address(&address).then_some(address)
}

pub fn is_address(text: &str) -> bool {
    text.len() == 12 && text.bytes().all(|b| b.is_ascii_hexdigit())
}

/// Goes by address, since "AirPods" is also part of "AirPods Pro". Hands-free paths carry none, so those go by name.
fn is_same_device(path: &str, endpoint: &str, name: &str, address: Option<&str>) -> bool {
    match (address, path.split(['#', '&', '_']).find(|part| is_address(part))) {
        (Some(wanted), Some(found)) => wanted == found,
        _ => endpoint.to_lowercase().contains(&name.to_lowercase()),
    }
}

/// False when the device has no Bluetooth audio endpoint.
fn set_link(id: &str, name: &str, connect: bool) -> Result<bool, String> {
    let address = address_of(id);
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
            let Some((path, driver)) = bluetooth_driver(&enumerator, &endpoint) else { continue };
            if !is_same_device(&path, &device_name(&endpoint), name, address.as_deref()) {
                continue;
            }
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
pub async fn bluetooth_set_connected(id: String, name: String, connected: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || set_link(&id, &name, connected))
        .await
        .map_err(|e| e.to_string())?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_device_is_not_mistaken_for_one_with_a_longer_name() {
        let pro = r"{2}.\\?\bthenum#{0000110b-0000-1000-8000-00805f9b34fb}_localmfg&0002#a&1&0&aabbccddeeff_c00000000#{6994ad04-93ef-11d0-a3cc-00a0c9223196}\src";
        let airpods = address_of("Bluetooth#Bluetooth00:11:22:33:44:55-11:22:33:44:55:66");
        let airpods_pro = address_of("Bluetooth#Bluetooth00:11:22:33:44:55-aa:bb:cc:dd:ee:ff");
        assert!(!is_same_device(pro, "Headphones (AirPods Pro)", "AirPods", airpods.as_deref()));
        assert!(is_same_device(pro, "Renamed", "AirPods Pro", airpods_pro.as_deref()));
        assert!(is_same_device(r"{2}.\\?\bthhfenum#bthhfpaudio#a&1&0&97", "Headset (AirPods Pro)", "AirPods Pro", airpods_pro.as_deref()));
    }
}

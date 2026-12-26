use std::collections::HashMap;

use windows::core::{GUID, PCWSTR};
use windows::Win32::Devices::DeviceAndDriverInstallation::{
    CM_Get_DevNode_PropertyW, CM_Get_Device_ID_ListW, CM_Get_Device_ID_List_SizeW, CM_Locate_DevNodeW,
    CM_GETIDLIST_FILTER_ENUMERATOR, CM_GETIDLIST_FILTER_PRESENT, CM_LOCATE_DEVNODE_NORMAL, CR_SUCCESS,
};
use windows::Win32::Devices::Properties::{DEVPROPTYPE, DEVPROP_TYPE_BYTE};
use windows::Win32::Foundation::DEVPROPKEY;

use crate::bluetooth_audio::is_address;

const BATTERY_LEVEL: DEVPROPKEY = DEVPROPKEY { fmtid: GUID::from_u128(0x104ea319_6ee2_4701_bd47_8ddbf425bbe5), pid: 2 };

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(std::iter::once(0)).collect()
}

fn device_ids(enumerator: &str) -> Vec<String> {
    let filter = wide(enumerator);
    let flags = CM_GETIDLIST_FILTER_ENUMERATOR | CM_GETIDLIST_FILTER_PRESENT;
    unsafe {
        let mut length = 0u32;
        if CM_Get_Device_ID_List_SizeW(&mut length, PCWSTR(filter.as_ptr()), flags) != CR_SUCCESS || length == 0 {
            return Vec::new();
        }
        let mut buffer = vec![0u16; length as usize];
        if CM_Get_Device_ID_ListW(PCWSTR(filter.as_ptr()), &mut buffer, flags) != CR_SUCCESS {
            return Vec::new();
        }
        buffer.split(|c| *c == 0).filter(|id| !id.is_empty()).map(String::from_utf16_lossy).collect()
    }
}

fn battery_of(device_id: &str) -> Option<u8> {
    let id = wide(device_id);
    unsafe {
        let mut node = 0u32;
        if CM_Locate_DevNodeW(&mut node, PCWSTR(id.as_ptr()), CM_LOCATE_DEVNODE_NORMAL) != CR_SUCCESS {
            return None;
        }
        let (mut kind, mut level, mut size) = (DEVPROPTYPE::default(), 0u8, 1u32);
        let status = CM_Get_DevNode_PropertyW(node, &BATTERY_LEVEL, &mut kind, Some(&mut level), &mut size, 0);
        (status == CR_SUCCESS && kind == DEVPROP_TYPE_BYTE && level <= 100).then_some(level)
    }
}

fn address_in(device_id: &str) -> Option<String> {
    device_id.split(['\\', '&', '_']).find(|part| is_address(part)).map(str::to_ascii_lowercase)
}

/// Battery percent by device address. Headsets report it on their hands-free entry, not on the device itself.
pub fn battery_levels() -> HashMap<String, u8> {
    ["BTHENUM", "BTHLE"]
        .into_iter()
        .flat_map(device_ids)
        .filter_map(|id| Some((address_in(&id)?, battery_of(&id)?)))
        .collect()
}

pub fn kind_from_class(class: u32) -> &'static str {
    match (class >> 8) & 0x1f {
        2 => "phone",
        4 => "audio",
        5 => match ((class >> 6) & 0x3, (class >> 2) & 0xf) {
            (_, 1 | 2) => "gamepad",
            (1 | 3, _) => "keyboard",
            (2, _) => "mouse",
            _ => "other",
        },
        _ => "other",
    }
}

pub fn kind_from_appearance(appearance: u16) -> &'static str {
    match (appearance >> 6, appearance & 0x3f) {
        (0x01, _) => "phone",
        (0x0f, 1) => "keyboard",
        (0x0f, 2) => "mouse",
        (0x0f, 3 | 4) => "gamepad",
        (0x21 | 0x22 | 0x25, _) => "audio",
        _ => "other",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_address_is_found_in_both_kinds_of_device_id() {
        let headset = r"BTHENUM\{0000111E-0000-1000-8000-00805F9B34FB}_VID&0001004C_PID&2014\7&317D9AF&0&AABBCCDDEEFF_C00000000";
        let mouse = r"BTHLE\DEV_AABBCCDDEEFF\A&27FD5A4E&0&AABBCCDDEEFF";
        assert_eq!(address_in(headset).as_deref(), Some("aabbccddeeff"));
        assert_eq!(address_in(mouse).as_deref(), Some("aabbccddeeff"));
        assert_eq!(address_in(r"BTHLE\{0000180F}\1&2"), None);
    }

    #[test]
    fn device_kinds() {
        assert_eq!(kind_from_class(2360344), "audio");
        assert_eq!(kind_from_class(0x002580), "mouse");
        assert_eq!(kind_from_class(0x002540), "keyboard");
        assert_eq!(kind_from_class(0x002508), "gamepad");
        assert_eq!(kind_from_appearance(962), "mouse");
        assert_eq!(kind_from_appearance(961), "keyboard");
        assert_eq!(kind_from_appearance(964), "gamepad");
        assert_eq!(kind_from_appearance(0), "other");
    }
}

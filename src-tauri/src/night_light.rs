// Windows has no API for night light; this reads and writes the record the Settings page keeps.
use windows::core::{w, PCWSTR};
use windows::Win32::System::Registry::{
    RegGetValueW, RegSetKeyValueW, HKEY_CURRENT_USER, REG_BINARY, RRF_RT_REG_BINARY,
};

const KEY: PCWSTR = w!("Software\\Microsoft\\Windows\\CurrentVersion\\CloudStore\\Store\\DefaultAccount\\Current\\default$windows.data.bluelightreduction.bluelightreductionstate\\windows.data.bluelightreduction.bluelightreductionstate");
const VALUE: PCWSTR = w!("Data");
const BLOCK: [u8; 4] = [0x43, 0x42, 0x01, 0x00];
const UNIX_TO_FILETIME_SECS: u64 = 11_644_473_600;

fn varint(mut value: u64, out: &mut Vec<u8>) {
    while value >= 0x80 {
        out.push(value as u8 | 0x80);
        value >>= 7;
    }
    out.push(value as u8);
}

fn record(on: bool, unix_secs: u64) -> Vec<u8> {
    let mut inner = BLOCK.to_vec();
    if on {
        inner.extend([0x10, 0x00]);
    }
    inner.extend([0xD0, 0x0A, 0x02, 0xC6, 0x14]);
    varint((unix_secs + UNIX_TO_FILETIME_SECS) * 10_000_000, &mut inner);
    inner.push(0x00);

    let mut data = BLOCK.to_vec();
    data.extend([0x0A, 0x02, 0x01, 0x00, 0x2A, 0x06]);
    varint(unix_secs, &mut data);
    data.extend([0x2A, 0x2B, 0x0E, inner.len() as u8]);
    data.extend(inner);
    data.extend([0x00, 0x00, 0x00]);
    data
}

fn is_on(data: &[u8]) -> bool {
    data.windows(BLOCK.len())
        .enumerate()
        .filter(|(_, w)| *w == BLOCK)
        .nth(1)
        .map(|(at, _)| data[at + BLOCK.len()..].starts_with(&[0x10, 0x00]))
        .unwrap_or(false)
}

fn read() -> Option<Vec<u8>> {
    let mut data = vec![0u8; 256];
    let mut size = data.len() as u32;
    let status = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, KEY, VALUE, RRF_RT_REG_BINARY, None, Some(data.as_mut_ptr().cast()), Some(&mut size))
    };
    status.is_ok().then(|| {
        data.truncate(size as usize);
        data
    })
}

#[tauri::command]
pub fn get_night_light() -> bool {
    read().map(|data| is_on(&data)).unwrap_or(false)
}

#[tauri::command]
pub fn set_night_light(on: bool) -> Result<(), String> {
    let now = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map_err(|e| e.to_string())?
        .as_secs();
    let data = record(on, now);
    let status = unsafe {
        RegSetKeyValueW(HKEY_CURRENT_USER, KEY, VALUE, REG_BINARY.0, Some(data.as_ptr().cast()), data.len() as u32)
    };
    status.ok().map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn records_have_the_lengths_windows_writes_and_read_back() {
        let (on, off) = (record(true, 1_797_000_000), record(false, 1_797_000_000));
        assert_eq!((on.len(), off.len()), (43, 41));
        assert!(is_on(&on));
        assert!(!is_on(&off));
        assert!(!is_on(&[0x43, 0x42, 0x01, 0x00, 0x0A, 0x02, 0x01, 0x00, 0x2A, 0x2A, 0x00, 0x00, 0x00]));
    }
}

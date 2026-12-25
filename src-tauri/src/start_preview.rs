//! Live picture of an app's window for the full screen Start menu. Windows draws it into a small
//! window of its own above the menu, which gives it round corners and works for every kind of app.

use std::sync::atomic::{AtomicIsize, Ordering};
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, WebviewWindow};
use windows::core::{w, BOOL};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, RECT, WPARAM};
use windows::Win32::Graphics::Dwm::{
    DwmQueryThumbnailSourceSize, DwmRegisterThumbnail, DwmSetWindowAttribute, DwmUnregisterThumbnail, DwmUpdateThumbnailProperties,
    DWMWA_BORDER_COLOR, DWMWA_WINDOW_CORNER_PREFERENCE, DWMWCP_ROUND, DWM_THUMBNAIL_PROPERTIES, DWM_TNP_OPACITY,
    DWM_TNP_RECTDESTINATION, DWM_TNP_VISIBLE,
};
use windows::Win32::Graphics::Gdi::{ClientToScreen, GetStockObject, BLACK_BRUSH, HBRUSH};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::WindowsAndMessaging::*;

const DWMWA_COLOR_NONE: u32 = 0xFFFF_FFFE;

static HOST: AtomicIsize = AtomicIsize::new(0);
static APP: OnceLock<AppHandle> = OnceLock::new();
/// (window on show, its thumbnail)
static SHOWN: Mutex<Option<(isize, isize)>> = Mutex::new(None);

unsafe extern "system" fn host_proc(hwnd: HWND, message: u32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    let tell = |event: &str, value: i32| {
        if let Some(app) = APP.get() {
            let _ = app.emit_to(crate::start_menu::SCREEN, event, value);
        }
    };
    match message {
        // The keyboard stays with the menu.
        WM_MOUSEACTIVATE => return LRESULT(MA_NOACTIVATE as isize),
        WM_LBUTTONUP => tell("start-preview-click", 0),
        WM_MOUSEWHEEL => tell("start-preview-wheel", -(((wparam.0 >> 16) & 0xFFFF) as i16 as i32)),
        _ => return DefWindowProcW(hwnd, message, wparam, lparam),
    }
    LRESULT(0)
}

/// Owned by the menu's window, so it stays above it and goes away with it.
unsafe fn host_window(owner: HWND) -> Option<HWND> {
    let existing = HWND(HOST.load(Ordering::Relaxed) as *mut _);
    if IsWindow(Some(existing)).as_bool() && GetWindow(existing, GW_OWNER).is_ok_and(|o| o == owner) {
        return Some(existing);
    }
    let instance = GetModuleHandleW(None).ok()?.into();
    let class = WNDCLASSW {
        lpfnWndProc: Some(host_proc),
        hInstance: instance,
        hCursor: LoadCursorW(None, IDC_HAND).unwrap_or_default(),
        hbrBackground: HBRUSH(GetStockObject(BLACK_BRUSH).0),
        lpszClassName: w!("NectarStartPreview"),
        ..Default::default()
    };
    // Fails when it is registered already, which is fine.
    RegisterClassW(&class);
    let host = CreateWindowExW(
        WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE | WS_EX_TOPMOST,
        w!("NectarStartPreview"),
        w!("Nectar Start preview"),
        WS_POPUP,
        0, 0, 1, 1,
        Some(owner),
        None,
        Some(instance),
        None,
    )
    .ok()?;
    // Windows 11 only, older versions keep square corners.
    let _ = DwmSetWindowAttribute(host, DWMWA_WINDOW_CORNER_PREFERENCE, &DWMWCP_ROUND as *const _ as *const _, 4);
    let _ = DwmSetWindowAttribute(host, DWMWA_BORDER_COLOR, &DWMWA_COLOR_NONE as *const _ as *const _, 4);
    HOST.store(host.0 as isize, Ordering::Relaxed);
    Some(host)
}

#[derive(Serialize, Clone, Copy, PartialEq, Debug)]
pub struct Area {
    left: i32,
    top: i32,
    width: i32,
    height: i32,
}

/// The largest area with the window's own shape, centered. Small windows are not blown up.
fn fit(source: (i32, i32), area: Area) -> Option<Area> {
    let (w, h) = source;
    if w < 64 || h < 64 || area.width < 1 || area.height < 1 {
        return None;
    }
    let scale = (area.width as f64 / w as f64).min(area.height as f64 / h as f64).min(1.0);
    let width = (w as f64 * scale).round() as i32;
    let height = (h as f64 * scale).round() as i32;
    Some(Area { left: area.left + (area.width - width) / 2, top: area.top + (area.height - height) / 2, width, height })
}

fn release(shown: &mut Option<(isize, isize)>) {
    if let Some((_, thumbnail)) = shown.take() {
        let _ = unsafe { DwmUnregisterThumbnail(thumbnail) };
    }
}

/// `left` to `height` are physical pixels in the menu's window. Returns where the picture went, or
/// nothing when the window has none, such as a minimized one.
#[tauri::command]
pub fn start_preview_show(window: WebviewWindow, hwnd: isize, left: i32, top: i32, width: i32, height: i32) -> Option<Area> {
    let _ = APP.set(window.app_handle().clone());
    let owner = window.hwnd().ok()?;
    let source = HWND(hwnd as *mut _);
    let mut shown = SHOWN.lock().ok()?;
    unsafe {
        let host = host_window(owner)?;
        if shown.map(|(current, _)| current) != Some(hwnd) || !IsWindow(Some(source)).as_bool() {
            release(&mut shown);
            *shown = DwmRegisterThumbnail(host, source).ok().map(|thumbnail| (hwnd, thumbnail));
        }
        let placed = shown.and_then(|(_, thumbnail)| {
            let size = DwmQueryThumbnailSourceSize(thumbnail).ok()?;
            Some((thumbnail, fit((size.cx, size.cy), Area { left, top, width, height })?))
        });
        let Some((thumbnail, area)) = placed else {
            release(&mut shown);
            let _ = ShowWindow(host, SW_HIDE);
            return None;
        };
        let properties = DWM_THUMBNAIL_PROPERTIES {
            dwFlags: DWM_TNP_RECTDESTINATION | DWM_TNP_VISIBLE | DWM_TNP_OPACITY,
            rcDestination: RECT { left: 0, top: 0, right: area.width, bottom: area.height },
            opacity: 255,
            fVisible: BOOL(1),
            ..Default::default()
        };
        let _ = DwmUpdateThumbnailProperties(thumbnail, &properties);
        let mut origin = windows::Win32::Foundation::POINT { x: area.left, y: area.top };
        let _ = ClientToScreen(owner, &mut origin);
        let _ = SetWindowPos(host, None, origin.x, origin.y, area.width, area.height, SWP_NOACTIVATE | SWP_NOZORDER | SWP_SHOWWINDOW);
        Some(area)
    }
}

#[tauri::command]
pub fn start_preview_hide() {
    hide();
}

pub fn hide() {
    if let Ok(mut shown) = SHOWN.lock() {
        release(&mut shown);
    }
    let host = HWND(HOST.load(Ordering::Relaxed) as *mut _);
    // Async, a crashed page is cleaned up from another thread.
    let _ = unsafe { ShowWindowAsync(host, SW_HIDE) };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn picture_keeps_the_shape_of_its_window() {
        let area = Area { left: 100, top: 50, width: 800, height: 600 };
        assert_eq!(fit((1600, 900), area), Some(Area { left: 100, top: 125, width: 800, height: 450 }));
        assert_eq!(fit((600, 1200), area), Some(Area { left: 350, top: 50, width: 300, height: 600 }));
        assert_eq!(fit((400, 300), area), Some(Area { left: 300, top: 200, width: 400, height: 300 }));
        assert_eq!(fit((160, 28), area), None);
    }
}

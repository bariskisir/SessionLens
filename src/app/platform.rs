use crate::foundation::NAME;
use anyhow::Result;
use gpui_kit::Window;

pub fn startup(enabled: bool) -> Result<()> {
    if cfg!(debug_assertions) {
        return Ok(());
    }
    let exe = std::env::current_exe()?;
    #[cfg(windows)]
    {
        use winreg::{RegKey, enums::HKEY_CURRENT_USER};
        let user = RegKey::predef(HKEY_CURRENT_USER);
        let (run, _) = user.create_subkey(r"Software\Microsoft\Windows\CurrentVersion\Run")?;
        if enabled {
            run.set_value(NAME, &format!("\"{}\" --hidden", exe.display()))?
        } else {
            let _ = run.delete_value(NAME);
        }
        let (toast, _) =
            user.create_subkey(r"Software\Classes\AppUserModelId\com.bariskisir.sessionlens")?;
        toast.set_value("DisplayName", &NAME)?;
    }
    #[cfg(target_os = "linux")]
    {
        let file = directories::BaseDirs::new()
            .ok_or_else(|| anyhow::anyhow!("Missing config"))?
            .config_dir()
            .join("autostart/session-lens.desktop");
        let launch_path = std::env::var_os("APPIMAGE")
            .map(std::path::PathBuf::from)
            .unwrap_or(exe);
        let quoted = launch_path
            .display()
            .to_string()
            .replace('\\', "\\\\")
            .replace('"', "\\\"")
            .replace('%', "%%");
        login_file(
            &file,
            enabled,
            &format!(
                "[Desktop Entry]\nType=Application\nName={NAME}\nExec=\"{quoted}\" --hidden\n"
            ),
        )?;
    }
    #[cfg(target_os = "macos")]
    {
        let file = directories::BaseDirs::new()
            .ok_or_else(|| anyhow::anyhow!("Missing home"))?
            .home_dir()
            .join("Library/LaunchAgents/com.bariskisir.sessionlens.plist");
        let escaped = exe
            .display()
            .to_string()
            .replace('&', "&amp;")
            .replace('<', "&lt;")
            .replace('>', "&gt;");
        login_file(
            &file,
            enabled,
            &format!(
                r#"<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>Label</key><string>com.bariskisir.sessionlens</string><key>ProgramArguments</key><array><string>{escaped}</string><string>--hidden</string></array><key>RunAtLoad</key><true/></dict></plist>"#
            ),
        )?;
    }
    Ok(())
}
#[cfg(not(windows))]
fn login_file(file: &std::path::Path, enabled: bool, content: &str) -> Result<()> {
    if enabled {
        std::fs::create_dir_all(
            file.parent()
                .ok_or_else(|| anyhow::anyhow!("No directory"))?,
        )?;
        std::fs::write(file, content)?
    } else if file.exists() {
        std::fs::remove_file(file)?
    }
    Ok(())
}
#[cfg(windows)]
pub fn configure(w: &Window, top: bool, popup: bool) {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    use windows_sys::Win32::UI::WindowsAndMessaging::*;
    let Ok(handle) = HasWindowHandle::window_handle(w) else {
        return;
    };
    let RawWindowHandle::Win32(raw) = handle.as_raw() else {
        return;
    };
    let hwnd = raw.hwnd.get() as *mut _;
    unsafe {
        if popup {
            let style = GetWindowLongW(hwnd, GWL_EXSTYLE) as u32;
            SetWindowLongW(
                hwnd,
                GWL_EXSTYLE,
                (style | WS_EX_NOACTIVATE | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW) as i32,
            );
            SetWindowLongW(hwnd, GWL_STYLE, (WS_POPUP | WS_VISIBLE) as i32);
        }
        SetWindowPos(
            hwnd,
            if top { HWND_TOPMOST } else { HWND_NOTOPMOST },
            0,
            0,
            0,
            0,
            SWP_NOACTIVATE | SWP_NOMOVE | SWP_NOSIZE | SWP_FRAMECHANGED,
        );
    }
}
#[cfg(windows)]
pub fn monitor_scale(x: i32, y: i32) -> Option<f32> {
    use windows_sys::Win32::{Foundation::POINT, Graphics::Gdi::*, UI::HiDpi::*};
    let mut dpi = 0;
    let mut vertical = 0;
    // The shell returns the tray rectangle in physical coordinates.
    unsafe {
        let monitor = MonitorFromPoint(POINT { x, y }, MONITOR_DEFAULTTONEAREST);
        let status = GetDpiForMonitor(monitor, MDT_EFFECTIVE_DPI, &mut dpi, &mut vertical);
        (status == 0 && dpi > 0).then_some(dpi as f32 / 96.)
    }
}

#[cfg(target_os = "macos")]
pub fn configure(w: &Window, top: bool, popup: bool) {
    use objc2_app_kit::{NSFloatingWindowLevel, NSNormalWindowLevel, NSView};
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    let Ok(handle) = HasWindowHandle::window_handle(w) else {
        return;
    };
    let RawWindowHandle::AppKit(raw) = handle.as_raw() else {
        return;
    };
    // GPUI owns the live view and invokes this callback on the AppKit thread.
    let view = unsafe { raw.ns_view.cast::<NSView>().as_ref() };
    if let Some(window) = view.window() {
        window.setLevel(if top {
            NSFloatingWindowLevel
        } else {
            NSNormalWindowLevel
        });
        window.setIgnoresMouseEvents(popup);
    }
}

#[cfg(target_os = "linux")]
pub fn configure(w: &Window, top: bool, popup: bool) {
    use raw_window_handle::{HasWindowHandle, RawWindowHandle};
    let Ok(handle) = HasWindowHandle::window_handle(w) else {
        return;
    };
    let id = match handle.as_raw() {
        RawWindowHandle::Xcb(h) => h.window.get(),
        RawWindowHandle::Xlib(h) => h.window as u32,
        _ => return,
    };
    let _ = configure_x11(id, top, popup);
}

#[cfg(target_os = "linux")]
fn configure_x11(id: u32, top: bool, popup: bool) -> Result<()> {
    use x11rb::{
        connection::Connection,
        protocol::{
            shape::{ConnectionExt as _, SK, SO},
            xproto::*,
        },
    };
    let (connection, screen) = x11rb::connect(None)?;
    let root = connection.setup().roots[screen].root;
    let state = connection
        .intern_atom(false, b"_NET_WM_STATE")?
        .reply()?
        .atom;
    let above = connection
        .intern_atom(false, b"_NET_WM_STATE_ABOVE")?
        .reply()?
        .atom;
    let event = ClientMessageEvent::new(32, id, state, [u32::from(top), above, 0, 1, 0]);
    connection.send_event(
        false,
        root,
        EventMask::SUBSTRUCTURE_REDIRECT | EventMask::SUBSTRUCTURE_NOTIFY,
        event,
    )?;
    if popup {
        connection.shape_rectangles(SO::SET, SK::INPUT, ClipOrdering::UNSORTED, id, 0, 0, &[])?;
    }
    connection.flush()?;
    Ok(())
}

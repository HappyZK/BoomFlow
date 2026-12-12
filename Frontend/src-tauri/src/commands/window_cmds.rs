//! Desktop window state, zoom, topmost pin, and smooth VSync bounds animation commands.

use std::{
    sync::{
        atomic::{AtomicU64, Ordering},
        LazyLock, Mutex,
    },
    time::{Duration, Instant},
};

use serde_json::Value;
use tauri::{window::Color, WebviewWindow, Window};

use crate::{
    error::{CommandError, CommandResult},
    models::WindowState,
    util::{bool_field, number_field, run_blocking_command},
};

const COMPACT_WINDOW_WIDTH: f64 = 400.0;

#[derive(Debug, Clone, Copy)]
struct WindowExpandAnchor {
    narrow_x: i32,
    expanded_x: i32,
}

static WINDOW_RESIZE_SEQ: AtomicU64 = AtomicU64::new(0);
static WINDOW_EXPAND_ANCHOR: LazyLock<Mutex<Option<WindowExpandAnchor>>> =
    LazyLock::new(|| Mutex::new(None));

#[tauri::command]
pub fn get_window_state(window: Window) -> CommandResult<WindowState> {
    Ok(WindowState {
        always_on_top: window.is_always_on_top().map_err(|error| {
            CommandError::new(
                "WINDOW_STATE_FAILED",
                "Failed to read window state.",
                error.to_string(),
            )
        })?,
    })
}

#[tauri::command]
pub fn set_always_on_top(window: Window, value: bool) -> CommandResult<WindowState> {
    window.set_always_on_top(value).map_err(|error| {
        CommandError::new(
            "WINDOW_TOPMOST_FAILED",
            "Failed to update window topmost state.",
            error.to_string(),
        )
    })?;
    get_window_state(window)
}

#[tauri::command]
pub fn minimize_window(window: Window) -> CommandResult<()> {
    window.minimize().map_err(|error| {
        CommandError::new(
            "WINDOW_MINIMIZE_FAILED",
            "Failed to minimize the window.",
            error.to_string(),
        )
    })
}

#[tauri::command]
pub fn close_window(window: Window) -> CommandResult<()> {
    window.close().map_err(|error| {
        CommandError::new(
            "WINDOW_CLOSE_FAILED",
            "Failed to close the window.",
            error.to_string(),
        )
    })
}

#[tauri::command]
pub fn set_window_zoom(window: WebviewWindow, value: f64) -> CommandResult<()> {
    let clamped = if value.is_finite() {
        value.clamp(0.5, 2.0)
    } else {
        1.0
    };
    window.set_zoom(clamped).map_err(|error| {
        CommandError::new(
            "WINDOW_ZOOM_FAILED",
            "Failed to update window zoom level.",
            error.to_string(),
        )
    })
}

fn parse_hex_background_color(hex_str: &str) -> Option<Color> {
    let raw = hex_str.trim().trim_start_matches('#');
    match raw.len() {
        6 => {
            let r = u8::from_str_radix(&raw[0..2], 16).ok()?;
            let g = u8::from_str_radix(&raw[2..4], 16).ok()?;
            let b = u8::from_str_radix(&raw[4..6], 16).ok()?;
            Some(Color(r, g, b, 255))
        }
        3 => {
            let r = u8::from_str_radix(&raw[0..1], 16).ok()? * 17;
            let g = u8::from_str_radix(&raw[1..2], 16).ok()? * 17;
            let b = u8::from_str_radix(&raw[2..3], 16).ok()? * 17;
            Some(Color(r, g, b, 255))
        }
        _ => None,
    }
}

#[cfg(windows)]
fn apply_window_bounds_atomic(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) {
    use std::ffi::c_void;

    const SWP_NOZORDER: u32 = 0x0004;
    const SWP_NOACTIVATE: u32 = 0x0010;
    const SWP_NOOWNERZORDER: u32 = 0x0200;

    extern "system" {
        fn SetWindowPos(
            hwnd: *mut c_void,
            hwnd_insert_after: *mut c_void,
            x: i32,
            y: i32,
            cx: i32,
            cy: i32,
            flags: u32,
        ) -> i32;
    }

    if let Ok(hwnd) = window.hwnd() {
        let ok = unsafe {
            SetWindowPos(
                hwnd.0 as *mut c_void,
                std::ptr::null_mut(),
                x,
                y,
                w.max(1),
                h.max(1),
                SWP_NOZORDER | SWP_NOACTIVATE | SWP_NOOWNERZORDER,
            )
        };
        if ok != 0 {
            return;
        }
    }
    let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(x, y)));
    let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
        w.max(1) as u32,
        h.max(1) as u32,
    )));
}

#[cfg(not(windows))]
fn apply_window_bounds_atomic(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) {
    let _ = window.set_position(tauri::Position::Physical(tauri::PhysicalPosition::new(x, y)));
    let _ = window.set_size(tauri::Size::Physical(tauri::PhysicalSize::new(
        w.max(1) as u32,
        h.max(1) as u32,
    )));
}

#[cfg(windows)]
fn wait_next_vsync() {
    #[link(name = "dwmapi")]
    extern "system" {
        fn DwmFlush() -> i32;
    }
    let before = Instant::now();
    let hr = unsafe { DwmFlush() };
    if hr != 0 || before.elapsed() < Duration::from_millis(2) {
        std::thread::sleep(Duration::from_millis(8));
    }
}

#[cfg(not(windows))]
fn wait_next_vsync() {
    std::thread::sleep(Duration::from_millis(12));
}

fn apply_window_bounds_on_main_sync(window: &WebviewWindow, x: i32, y: i32, w: i32, h: i32) {
    let (tx, rx) = std::sync::mpsc::sync_channel::<()>(1);
    let win = window.clone();
    if window
        .run_on_main_thread(move || {
            apply_window_bounds_atomic(&win, x, y, w, h);
            let _ = tx.send(());
        })
        .is_ok()
    {
        let _ = rx.recv_timeout(Duration::from_millis(250));
    }
}

#[tauri::command]
pub async fn set_window_size(window: WebviewWindow, payload: Value) -> CommandResult<()> {
    let width_logical = number_field(&payload, "width", COMPACT_WINDOW_WIDTH)
        .clamp(COMPACT_WINDOW_WIDTH, 1600.0);
    let animate = bool_field(&payload, "animate", true);
    let duration_ms = (number_field(&payload, "durationMs", 180.0).clamp(0.0, 450.0)) as u64;
    let bg_color = payload
        .get("backgroundHex")
        .and_then(Value::as_str)
        .and_then(parse_hex_background_color);
    let explicit_height = payload.get("height").and_then(Value::as_f64);

    let my_seq = WINDOW_RESIZE_SEQ.fetch_add(1, Ordering::SeqCst) + 1;

    run_blocking_command(move || {
        if let Some(color) = bg_color {
            let win = window.clone();
            let _ = window.run_on_main_thread(move || {
                let _ = win.set_background_color(Some(color));
            });
        }

        let scale = window.scale_factor().unwrap_or(1.0).max(0.5);
        let inner = window.inner_size().unwrap_or_else(|_| {
            tauri::PhysicalSize::new(
                (COMPACT_WINDOW_WIDTH * scale).round() as u32,
                (1000.0 * scale).round() as u32,
            )
        });
        let outer = window.outer_size().unwrap_or(inner);
        let pos = window
            .outer_position()
            .unwrap_or_else(|_| tauri::PhysicalPosition::new(0, 0));

        let frame_dw = (outer.width as i32) - (inner.width as i32);
        let frame_dh = (outer.height as i32) - (inner.height as i32);
        let current_height_logical = (inner.height as f64) / scale;
        let height_logical = explicit_height
            .unwrap_or(current_height_logical)
            .clamp(640.0, 1400.0);

        let start_x = pos.x;
        let start_y = pos.y;
        let start_w = outer.width as i32;
        let start_h = outer.height as i32;

        let mut target_w = (width_logical * scale).round() as i32 + frame_dw;
        let mut target_h = (height_logical * scale).round() as i32 + frame_dh;

        let work_rect = window
            .current_monitor()
            .ok()
            .flatten()
            .map(|m| {
                let wa = m.work_area();
                (
                    wa.position.x,
                    wa.position.y,
                    wa.size.width as i32,
                    wa.size.height as i32,
                )
            });

        let target_x = if let Some((wx, _wy, ww, wh)) = work_rect {
            let work_right = wx + ww;
            target_w = target_w.min(ww.max(1));
            target_h = target_h.min(wh.max(1));
            let max_x = (work_right - target_w).max(wx);
            let center_in_right_half = (start_x + start_w / 2) > (wx + ww / 2);

            let delta_threshold = (40.0 * scale) as i32;
            let anchor_tol = (48.0 * scale) as i32;

            if target_w > start_w + delta_threshold {
                let desired_x = if center_in_right_half {
                    (start_x + start_w - target_w).clamp(wx, max_x)
                } else {
                    start_x.clamp(wx, max_x)
                };
                if let Ok(mut anchor) = WINDOW_EXPAND_ANCHOR.lock() {
                    *anchor = Some(WindowExpandAnchor {
                        narrow_x: start_x,
                        expanded_x: desired_x,
                    });
                }
                desired_x
            } else if target_w + delta_threshold < start_w {
                let restored = WINDOW_EXPAND_ANCHOR.lock().ok().and_then(|mut guard| {
                    let a = guard.take()?;
                    if (start_x - a.expanded_x).abs() <= anchor_tol {
                        Some(a.narrow_x.clamp(wx, max_x))
                    } else {
                        None
                    }
                });
                restored.unwrap_or_else(|| {
                    if center_in_right_half {
                        (start_x + start_w - target_w).clamp(wx, max_x)
                    } else {
                        start_x.clamp(wx, max_x)
                    }
                })
            } else {
                start_x.clamp(wx, max_x)
            }
        } else {
            start_x
        };

        if start_x == target_x && start_w == target_w && start_h == target_h {
            return Ok(());
        }

        if !animate || duration_ms == 0 {
            if WINDOW_RESIZE_SEQ.load(Ordering::SeqCst) == my_seq {
                apply_window_bounds_on_main_sync(&window, target_x, start_y, target_w, target_h);
            }
            return Ok(());
        }

        let total = Duration::from_millis(duration_ms);
        let started = Instant::now();
        let mut last_applied = (start_x, start_w, start_h);

        loop {
            if WINDOW_RESIZE_SEQ.load(Ordering::SeqCst) != my_seq {
                return Ok(());
            }
            let t = (started.elapsed().as_secs_f64() / total.as_secs_f64()).min(1.0);
            let eased = 1.0 - (1.0 - t).powi(3);
            let cur_x = if t >= 1.0 {
                target_x
            } else {
                start_x + (((target_x - start_x) as f64) * eased).round() as i32
            };
            let cur_w = if t >= 1.0 {
                target_w
            } else {
                start_w + (((target_w - start_w) as f64) * eased).round() as i32
            };
            let cur_h = if t >= 1.0 {
                target_h
            } else {
                start_h + (((target_h - start_h) as f64) * eased).round() as i32
            };

            if (cur_x, cur_w, cur_h) != last_applied || t >= 1.0 {
                apply_window_bounds_on_main_sync(&window, cur_x, start_y, cur_w, cur_h);
                last_applied = (cur_x, cur_w, cur_h);
            }
            if t >= 1.0 {
                break;
            }
            wait_next_vsync();
        }
        Ok(())
    })
    .await
}

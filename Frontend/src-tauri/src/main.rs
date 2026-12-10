// Prevents additional console window on Windows in release, DO NOT REMOVE!!
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    let mut args = std::env::args().skip(1);
    if matches!(args.next().as_deref(), Some("--bfh-worker-relay")) {
        if let (Some(addr), Some(token)) = (args.next(), args.next()) {
            boomflow_desktop_lib::run_footprint_worker_relay(&addr, &token);
            return;
        }
    }
    boomflow_desktop_lib::run();
}

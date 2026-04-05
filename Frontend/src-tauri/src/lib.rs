mod ai_recognizer;
mod bridge;
mod commands;
mod component_cache;
mod edif;
mod error;
mod external_search;
mod install;
mod models;
mod settings;
mod system;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            if cfg!(debug_assertions) {
                app.handle().plugin(
                    tauri_plugin_log::Builder::default()
                        .level(log::LevelFilter::Info)
                        .build(),
                )?;
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_settings,
            commands::save_settings,
            commands::auto_detect_allegro,
            commands::auto_detect_capture,
            commands::get_system_font_families,
            commands::get_window_state,
            commands::set_always_on_top,
            commands::minimize_window,
            commands::close_window,
            commands::get_resource_update_status,
            commands::check_for_resource_updates,
            commands::download_resource_update,
            commands::apply_resource_update,
            commands::save_temp_silk_bmp,
            commands::diagnose,
            commands::get_bridge_status,
            commands::get_capture_bridge_status,
            commands::run_install,
            commands::capture_ping,
            commands::get_capture_bom_data,
            commands::export_capture_bom,
            commands::capture_reannotate,
            commands::place_silk,
            commands::auto_via,
            commands::add_dyn_shape,
            commands::create_pad,
            commands::get_symbol_list,
            commands::export_symbols,
            commands::get_installed_packages,
            commands::install_package,
            commands::uninstall_package,
            commands::update_package,
            commands::create_footprint,
            commands::create_symbol,
            commands::download_component_file,
            commands::place_component,
            commands::search_external,
            commands::ai_recognize
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

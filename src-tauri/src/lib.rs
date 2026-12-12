mod commands;
mod fonts;
mod mono;
mod printer;
mod table;
mod zpl;

use std::sync::Arc;

use printer::profile::ProfileStore;
use table::PickedPaths;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            let path = app.path().app_config_dir()?.join("printers.json");
            app.manage(Arc::new(ProfileStore::new(path)));
            app.manage(Arc::new(PickedPaths::default()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::preview_mono,
            commands::export_zpl,
            commands::list_printers,
            commands::save_printer,
            commands::delete_printer,
            commands::printer_status,
            commands::print_labels,
            commands::pick_table_file,
            commands::read_table,
            commands::list_fonts,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

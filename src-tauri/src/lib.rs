mod commands;
mod fonts;
mod mono;
mod picked;
mod printer;
mod table;

use std::sync::Arc;

use picked::PickedFiles;
use printer::{profile::ProfileStore, registry::Registry};
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_opener::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .setup(|app| {
            #[cfg(desktop)]
            {
                app.handle().plugin(tauri_plugin_process::init())?;
                // 개발 빌드가 릴리스 앱으로 바뀌지 않게 한다. 화면의 check()는 오류로 끝난다
                if !cfg!(debug_assertions) {
                    app.handle()
                        .plugin(tauri_plugin_updater::Builder::new().build())?;
                }
            }
            let path = app.path().app_config_dir()?.join("printers.json");
            app.manage(Arc::new(ProfileStore::new(path)));
            app.manage(Arc::new(Registry::default()));
            app.manage(Arc::new(PickedFiles::default()));
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::preview_mono,
            commands::export_commands,
            commands::list_drivers,
            commands::list_printers,
            commands::save_printer,
            commands::delete_printer,
            commands::printer_status,
            commands::print_labels,
            commands::pick_output_file,
            commands::pick_table_file,
            commands::read_table,
            commands::list_fonts,
        ])
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}

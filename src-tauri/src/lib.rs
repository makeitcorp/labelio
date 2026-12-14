pub mod ble;
mod commands;
mod fonts;
#[cfg(target_os = "macos")]
mod menu;
mod picked;
mod printer;
mod table;

use std::sync::Arc;

use picked::PickedFiles;
use printer::store::ProfileStore;
use tauri::Manager;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let builder = tauri::Builder::default();
    #[cfg(target_os = "macos")]
    let builder = builder
        .menu(menu::build)
        .on_menu_event(|app, event| menu::on_event(app, event.id().as_ref()));

    builder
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
            app.manage(Arc::new(printer::registry()));
            app.manage(Arc::new(PickedFiles::default()));
            app.manage(Arc::new(ble::Ble::default()));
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
            commands::find_printers,
            commands::pick_output_file,
            commands::pick_table_file,
            commands::read_table,
            commands::list_fonts,
            commands::mono_bits,
            commands::save_niimbot_printer,
            commands::ble_scan,
            commands::ble_connect,
            commands::ble_write,
            commands::ble_disconnect,
        ])
        .build(tauri::generate_context!())
        .expect("error while running tauri application")
        .run(|app, event| {
            // 붙여 둔 채로 끝나면 다른 기기가 프린터에 못 붙는다
            if let tauri::RunEvent::Exit = event {
                let radio = Arc::clone(&app.state::<Arc<ble::Ble>>());
                tauri::async_runtime::block_on(radio.disconnect_all());
            }
        });
}

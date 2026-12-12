//! macOS 메뉴

use tauri::{
    AppHandle, Manager,
    menu::{Menu, MenuItem},
};

const QUIT: &str = "quit";

/// 기본 「종료」(Cmd+Q)는 창 닫기 신호 없이 앱을 끝내서 저장할지 물을 틈이 없다.
/// 나머지 기본 메뉴는 그대로 두고 그 항목만 창을 닫는 것으로 바꾼다
pub fn build(app: &AppHandle) -> tauri::Result<Menu<tauri::Wry>> {
    let menu = Menu::default(app)?;
    let items = menu.items()?;
    let app_menu = items.first().and_then(|item| item.as_submenu());
    if let Some(app_menu) = app_menu {
        // 「종료」는 앱 메뉴의 마지막 항목이다
        if let Some(last) = app_menu.items()?.len().checked_sub(1) {
            app_menu.remove_at(last)?;
        }
        let text = format!("Quit {}", app.package_info().name);
        app_menu.append(&MenuItem::with_id(app, QUIT, text, true, Some("Cmd+Q"))?)?;
    }
    Ok(menu)
}

pub fn on_event(app: &AppHandle, id: &str) {
    if id != QUIT {
        return;
    }
    let windows = app.webview_windows();
    if windows.is_empty() {
        app.exit(0);
    }
    // 마지막 창이 닫히면 앱도 끝난다. 묻고 취소하면 그대로 남는다
    for window in windows.values() {
        if let Err(e) = window.close() {
            eprintln!("창을 닫지 못했습니다: {e}");
        }
    }
}

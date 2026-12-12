//! 화면에서 부르는 명령. 이름과 모양은 `src/ipc/commands.ts`와 같이 바꾼다.

use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::State;
use tauri_plugin_dialog::DialogExt;

use crate::{
    fonts,
    mono::{MonoOptions, png_data_url_to_mono},
    printer::{
        PrintJob, PrintResult, PrinterStatus, driver_for,
        profile::{PrinterProfile, ProfileStore},
    },
    table::{self, PickedPaths, TableRead, TableReadOptions},
    zpl,
};

/// 장수 칸에 잘못 친 큰 수로 라벨을 다 쓰지 않게 막는다
const MAX_COPIES: u32 = 999;

type Store<'a> = State<'a, Arc<ProfileStore>>;
type Picked<'a> = State<'a, Arc<PickedPaths>>;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintPage {
    png_data_url: String,
    copies: u32,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonoPreview {
    width: u32,
    height: u32,
    png_data_url: String,
    black_ratio: f64,
}

/// 변환, 파일, 네트워크 작업이 화면을 멈추지 않게 따로 돌린다
async fn blocking<T: Send + 'static>(
    work: impl FnOnce() -> Result<T, String> + Send + 'static,
) -> Result<T, String> {
    tauri::async_runtime::spawn_blocking(work)
        .await
        .map_err(|e| format!("작업이 중간에 멈췄습니다: {e}"))?
}

#[tauri::command]
pub async fn preview_mono(
    png_data_url: String,
    options: MonoOptions,
) -> Result<MonoPreview, String> {
    blocking(move || preview(&png_data_url, options)).await
}

#[tauri::command]
pub async fn export_zpl(png_data_url: String, options: MonoOptions) -> Result<String, String> {
    blocking(move || {
        Ok(zpl::encode(
            &png_data_url_to_mono(&png_data_url, options)?,
            1,
        ))
    })
    .await
}

#[tauri::command]
pub async fn list_printers(store: Store<'_>) -> Result<Vec<PrinterProfile>, String> {
    let store = Arc::clone(&store);
    blocking(move || store.list()).await
}

#[tauri::command]
pub async fn save_printer(
    store: Store<'_>,
    profile: PrinterProfile,
) -> Result<PrinterProfile, String> {
    let store = Arc::clone(&store);
    blocking(move || store.save(profile)).await
}

#[tauri::command]
pub async fn delete_printer(store: Store<'_>, id: String) -> Result<(), String> {
    let store = Arc::clone(&store);
    blocking(move || store.delete(&id)).await
}

#[tauri::command]
pub async fn printer_status(store: Store<'_>, id: String) -> Result<PrinterStatus, String> {
    let store = Arc::clone(&store);
    blocking(move || Ok(driver_for(&store.get(&id)?).status())).await
}

#[tauri::command]
pub async fn print_labels(
    store: Store<'_>,
    printer_id: String,
    pages: Vec<PrintPage>,
    options: MonoOptions,
) -> Result<PrintResult, String> {
    let store = Arc::clone(&store);
    blocking(move || {
        let (jobs, sent) = prepare_pages(&pages, options)?;
        driver_for(&store.get(&printer_id)?).print(&jobs)?;
        Ok(PrintResult { sent })
    })
    .await
}

/// 파일을 골랐으면 그 경로를 `read_table`로 읽을 수 있게 한다. 취소하면 없음
#[tauri::command]
pub async fn pick_table_file(
    window: tauri::Window,
    picked: Picked<'_>,
) -> Result<Option<String>, String> {
    let picked = Arc::clone(&picked);
    blocking(move || {
        let file = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("표 파일 열기")
            .add_filter("CSV, 엑셀", &table::extensions())
            .blocking_pick_file();
        let Some(file) = file else {
            return Ok(None);
        };
        let path = file
            .into_path()
            .map_err(|e| format!("이 위치의 파일은 열 수 없습니다. ({e})"))?;
        let text = path
            .to_str()
            .ok_or("파일 이름에 읽을 수 없는 글자가 있습니다. 이름을 바꿔 주세요.")?
            .to_owned();
        picked.allow(path);
        Ok(Some(text))
    })
    .await
}

#[tauri::command]
pub async fn read_table(
    picked: Picked<'_>,
    path: String,
    options: TableReadOptions,
) -> Result<TableRead, String> {
    let picked = Arc::clone(&picked);
    blocking(move || table::read(&picked, &path, &options)).await
}

#[tauri::command]
pub async fn list_fonts() -> Result<Vec<String>, String> {
    blocking(|| Ok(fonts::list_families())).await
}

fn preview(png_data_url: &str, options: MonoOptions) -> Result<MonoPreview, String> {
    let bitmap = png_data_url_to_mono(png_data_url, options)?;
    Ok(MonoPreview {
        width: bitmap.width,
        height: bitmap.height,
        png_data_url: bitmap.to_png_data_url()?,
        black_ratio: bitmap.black_ratio(),
    })
}

/// 뒤쪽 장이 잘못됐는데 앞 장이 먼저 인쇄되는 일이 없게, 연결하기 전에 전부 변환한다
fn prepare_pages(
    pages: &[PrintPage],
    options: MonoOptions,
) -> Result<(Vec<PrintJob>, u32), String> {
    if pages.is_empty() {
        return Err("인쇄할 라벨이 없습니다.".into());
    }
    let mut sent = 0u32;
    let mut jobs = Vec::with_capacity(pages.len());
    for (i, page) in pages.iter().enumerate() {
        let number = i + 1;
        if !(1..=MAX_COPIES).contains(&page.copies) {
            return Err(format!(
                "{number}번째 장: 장수는 1~{MAX_COPIES} 사이로 입력해 주세요."
            ));
        }
        sent = sent
            .checked_add(page.copies)
            .ok_or("인쇄할 장수가 너무 많습니다.")?;
        jobs.push(PrintJob {
            bitmap: png_data_url_to_mono(&page.png_data_url, options)
                .map_err(|e| format!("{number}번째 장: {e}"))?,
            copies: page.copies,
        });
    }
    Ok((jobs, sent))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::mono::tests::{PLAIN, png_url};

    fn label() -> String {
        png_url(
            8,
            1,
            png::ColorType::Grayscale,
            &[0, 0, 0, 0, 255, 255, 255, 255],
        )
    }

    #[test]
    fn preview_matches_frontend_contract() {
        let json = serde_json::to_value(preview(&label(), PLAIN).unwrap()).unwrap();
        assert_eq!(json["width"], 8);
        assert_eq!(json["height"], 1);
        assert_eq!(json["blackRatio"], 0.5);
        let url = json["pngDataUrl"].as_str().unwrap();
        assert!(url.starts_with("data:image/png;base64,"));

        let options: MonoOptions =
            serde_json::from_value(serde_json::json!({ "threshold": 128, "dither": false }))
                .unwrap();
        assert_eq!(options.threshold, 128);
    }

    #[test]
    fn status_matches_frontend_contract() {
        let json = serde_json::to_value(PrinterStatus::default()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "online": false, "ready": false, "paused": false, "paperOut": false,
                "ribbonOut": false, "headOpen": false, "labelWidthDots": null,
                "labelLengthDots": null, "message": ""
            })
        );
    }

    #[test]
    fn checks_every_page_before_printing() {
        let page = |png_data_url: String, copies| PrintPage {
            png_data_url,
            copies,
        };
        let (jobs, sent) = prepare_pages(&[page(label(), 3), page(label(), 1)], PLAIN).unwrap();
        let copies: Vec<u32> = jobs.iter().map(|job| job.copies).collect();
        assert_eq!((copies, sent), (vec![3, 1], 4));

        assert!(prepare_pages(&[], PLAIN).is_err());
        for copies in [0, MAX_COPIES + 1] {
            let pages = [page(label(), 1), page(label(), copies)];
            let error = prepare_pages(&pages, PLAIN).unwrap_err();
            assert!(error.starts_with("2번째 장"), "{error}");
        }
        let pages = [page(label(), 1), page("깨짐".into(), 1)];
        let error = prepare_pages(&pages, PLAIN).unwrap_err();
        assert!(error.starts_with("2번째 장"), "{error}");
    }

    #[test]
    fn page_matches_frontend_contract() {
        let page: PrintPage =
            serde_json::from_value(serde_json::json!({ "pngDataUrl": "x", "copies": 2 })).unwrap();
        assert_eq!((page.png_data_url.as_str(), page.copies), ("x", 2));
    }
}

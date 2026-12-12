//! 화면에서 부르는 명령. 이름과 모양은 `src/ipc/commands.ts`와 같이 바꾼다.

use std::sync::Arc;

use serde::Serialize;
use tauri::State;

use crate::{
    fonts,
    mono::{MonoBitmap, MonoOptions, png_data_url_to_mono},
    printer::{
        PrintResult, PrinterStatus, driver_for,
        profile::{PrinterProfile, ProfileStore},
    },
    zpl,
};

/// 장수 칸에 잘못 친 큰 수로 라벨을 다 쓰지 않게 막는다
const MAX_COPIES: u32 = 999;

type Store<'a> = State<'a, Arc<ProfileStore>>;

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
    pages: Vec<String>,
    options: MonoOptions,
    copies: u32,
) -> Result<PrintResult, String> {
    let store = Arc::clone(&store);
    blocking(move || {
        let (bitmaps, sent) = prepare_pages(&pages, options, copies)?;
        driver_for(&store.get(&printer_id)?).print(&bitmaps, copies)?;
        Ok(PrintResult { sent })
    })
    .await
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
    pages: &[String],
    options: MonoOptions,
    copies: u32,
) -> Result<(Vec<MonoBitmap>, u32), String> {
    if pages.is_empty() {
        return Err("인쇄할 라벨이 없습니다.".into());
    }
    if !(1..=MAX_COPIES).contains(&copies) {
        return Err(format!("장수는 1~{MAX_COPIES} 사이로 입력해 주세요."));
    }
    let sent = u32::try_from(pages.len())
        .ok()
        .and_then(|n| n.checked_mul(copies))
        .ok_or("인쇄할 장수가 너무 많습니다.")?;
    let bitmaps = pages
        .iter()
        .enumerate()
        .map(|(i, page)| {
            png_data_url_to_mono(page, options).map_err(|e| format!("{}번째 장: {e}", i + 1))
        })
        .collect::<Result<_, _>>()?;
    Ok((bitmaps, sent))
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
        let (bitmaps, sent) = prepare_pages(&[label(), label()], PLAIN, 3).unwrap();
        assert_eq!((bitmaps.len(), sent), (2, 6));

        assert!(prepare_pages(&[], PLAIN, 1).is_err());
        assert!(prepare_pages(&[label()], PLAIN, 0).is_err());
        assert!(prepare_pages(&[label()], PLAIN, MAX_COPIES + 1).is_err());
        let error = prepare_pages(&[label(), "깨짐".into()], PLAIN, 1).unwrap_err();
        assert!(error.starts_with("2번째 장"), "{error}");
    }
}

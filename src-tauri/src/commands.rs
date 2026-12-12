//! 화면에서 부르는 명령. 이름과 모양은 `src/ipc/commands.ts`와 같이 바꾼다.

use std::{
    path::{Path, PathBuf},
    sync::Arc,
};

use base64::{Engine, prelude::BASE64_STANDARD};
use labelio_core::{
    language::PrintSettings,
    mono::{MonoOptions, png_data_url_to_mono},
    printer::{PrintJob, Printer, PrinterStatus, export},
    profile::PrinterProfile,
    registry::{DriverList, Registry},
};
use serde::{Deserialize, Serialize};
use tauri::State;
use tauri_plugin_dialog::{DialogExt, FilePath};

use crate::{
    fonts,
    picked::{PickedFiles, PickedPaths},
    printer::store::ProfileStore,
    table::{self, TableRead, TableReadOptions},
};

/// 장수 칸에 잘못 친 큰 수로 라벨을 다 쓰지 않게 막는다
const MAX_COPIES: u32 = 999;

type Store<'a> = State<'a, Arc<ProfileStore>>;
type Drivers<'a> = State<'a, Arc<Registry>>;
type Picked<'a> = State<'a, Arc<PickedFiles>>;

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

/// 무엇의 명령으로 저장할지
#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum ExportTarget {
    Printer {
        #[serde(rename = "printerId")]
        printer_id: String,
    },
    Language {
        language: String,
        dpi: u32,
    },
}

#[derive(Debug, PartialEq, Serialize)]
pub struct ExportedCommands {
    /// 글자가 아닌 바이트가 섞일 수 있다
    base64: String,
    extension: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintResult {
    /// 보낸 라벨 장수 (장마다 copies를 더한 값)
    pub sent: u32,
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
pub async fn export_commands(
    store: Store<'_>,
    drivers: Drivers<'_>,
    target: ExportTarget,
    pages: Vec<PrintPage>,
    options: MonoOptions,
) -> Result<ExportedCommands, String> {
    let (store, drivers) = (Arc::clone(&store), Arc::clone(&drivers));
    blocking(move || export_to(&store, &drivers, &target, &pages, options)).await
}

#[tauri::command]
pub fn list_drivers(drivers: Drivers<'_>) -> DriverList {
    drivers.describe()
}

#[tauri::command]
pub async fn list_printers(store: Store<'_>) -> Result<Vec<PrinterProfile>, String> {
    let store = Arc::clone(&store);
    blocking(move || store.list()).await
}

#[tauri::command]
pub async fn save_printer(
    store: Store<'_>,
    drivers: Drivers<'_>,
    picked: Picked<'_>,
    profile: PrinterProfile,
) -> Result<PrinterProfile, String> {
    let (store, drivers, picked) = (
        Arc::clone(&store),
        Arc::clone(&drivers),
        Arc::clone(&picked),
    );
    blocking(move || save(&store, &drivers, &picked.outputs, profile)).await
}

#[tauri::command]
pub async fn delete_printer(store: Store<'_>, id: String) -> Result<(), String> {
    let store = Arc::clone(&store);
    blocking(move || store.delete(&id)).await
}

#[tauri::command]
pub async fn printer_status(
    store: Store<'_>,
    drivers: Drivers<'_>,
    id: String,
) -> Result<PrinterStatus, String> {
    let (store, drivers) = (Arc::clone(&store), Arc::clone(&drivers));
    blocking(move || Printer::new(&drivers, store.get(&id)?)?.status()).await
}

#[tauri::command]
pub async fn print_labels(
    store: Store<'_>,
    drivers: Drivers<'_>,
    printer_id: String,
    pages: Vec<PrintPage>,
    options: MonoOptions,
) -> Result<PrintResult, String> {
    let (store, drivers) = (Arc::clone(&store), Arc::clone(&drivers));
    blocking(move || {
        let (jobs, sent) = prepare_pages(&pages, options)?;
        Printer::new(&drivers, store.get(&printer_id)?)?.print(&jobs)?;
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
        file.map(|file| allow(&picked.tables, file)).transpose()
    })
    .await
}

/// 파일에 쓰는 프린터의 저장 위치를 고른다. 취소하면 없음
#[tauri::command]
pub async fn pick_output_file(
    window: tauri::Window,
    picked: Picked<'_>,
) -> Result<Option<String>, String> {
    let picked = Arc::clone(&picked);
    blocking(move || {
        let file = window
            .dialog()
            .file()
            .set_parent(&window)
            .set_title("프린터 명령을 저장할 파일")
            .set_file_name("label.prn")
            .blocking_save_file();
        file.map(|file| allow(&picked.outputs, file)).transpose()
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
    blocking(move || table::read(&picked.tables, &path, &options)).await
}

#[tauri::command]
pub async fn list_fonts() -> Result<Vec<String>, String> {
    blocking(|| Ok(fonts::list_families())).await
}

/// 고른 파일을 허용 목록에 넣고 화면에 넘길 경로를 돌려준다
fn allow(picked: &PickedPaths, file: FilePath) -> Result<String, String> {
    let path: PathBuf = file
        .into_path()
        .map_err(|e| format!("이 위치의 파일은 쓸 수 없습니다. ({e})"))?;
    let text = path
        .to_str()
        .ok_or("파일 이름에 읽을 수 없는 글자가 있습니다. 이름을 바꿔 주세요.")?
        .to_owned();
    picked.allow(path);
    Ok(text)
}

/// 인쇄가 덮어쓸 파일은 사용자가 고른 것이거나 이미 그 프린터에 저장된 것이어야 한다
fn save(
    store: &ProfileStore,
    drivers: &Registry,
    outputs: &PickedPaths,
    profile: PrinterProfile,
) -> Result<PrinterProfile, String> {
    let profile = drivers.check(profile)?;
    let files = drivers.output_files(&profile)?;
    if !files.iter().all(|file| outputs.contains(Path::new(file))) {
        let saved = store.get(&profile.id).ok();
        if saved.is_none_or(|saved| saved.transport != profile.transport) {
            return Err("저장할 파일을 「찾아보기」로 다시 골라 주세요.".into());
        }
    }
    store.save(profile)
}

fn export_to(
    store: &ProfileStore,
    drivers: &Registry,
    target: &ExportTarget,
    pages: &[PrintPage],
    options: MonoOptions,
) -> Result<ExportedCommands, String> {
    let (jobs, _) = prepare_pages(pages, options)?;
    let (bytes, extension) = match target {
        ExportTarget::Printer { printer_id } => {
            Printer::new(drivers, store.get(printer_id)?)?.export(&jobs)?
        }
        ExportTarget::Language { language, dpi } => {
            let language = drivers.language(language)?;
            language.capabilities().check_dpi(*dpi)?;
            let settings = PrintSettings {
                dpi: *dpi,
                ..Default::default()
            };
            export(language, &jobs, &settings)?
        }
    };
    Ok(ExportedCommands {
        base64: BASE64_STANDARD.encode(bytes),
        extension,
    })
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
                .map_err(|e| format!("{number}번째 장: {e}"))?
                .into(),
            copies: page.copies,
        });
    }
    Ok((jobs, sent))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::printer::registry;
    use labelio_core::mono::MonoBitmap;

    const PLAIN: MonoOptions = MonoOptions {
        threshold: 128,
        dither: false,
    };

    fn label() -> String {
        MonoBitmap {
            width: 8,
            height: 1,
            data: vec![0xF0],
        }
        .to_png_data_url()
        .unwrap()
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
                "online": false, "ready": false, "paused": null, "paperOut": null,
                "ribbonOut": null, "headOpen": null, "labelWidthDots": null,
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

    fn store() -> (tempfile::TempDir, ProfileStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = ProfileStore::new(dir.path().join("printers.json"));
        (dir, store)
    }

    fn profile(language: &str, transport: serde_json::Value) -> PrinterProfile {
        serde_json::from_value(serde_json::json!({
            "id": "", "name": "이름", "language": language,
            "transport": transport, "dpi": 203, "media": { "density": 9 }
        }))
        .unwrap()
    }

    #[test]
    fn exports_for_a_printer_or_a_language() {
        let (_dir, store) = store();
        let drivers = registry();
        let tcp = serde_json::json!({ "kind": "tcp", "host": "192.0.2.10" });
        let saved = save(
            &store,
            &drivers,
            &PickedPaths::default(),
            profile("zpl", tcp),
        )
        .unwrap();
        let export = |target: serde_json::Value| {
            let target = serde_json::from_value(target).unwrap();
            let pages = [PrintPage {
                png_data_url: label(),
                copies: 2,
            }];
            export_to(&store, &drivers, &target, &pages, PLAIN)
        };
        let zpl = "^XA^PW8^LL1^LH0,0^FO0,0^GFA,1,1,1,F0^FS^PQ2^XZ";

        let file = export(serde_json::json!({ "language": "zpl", "dpi": 203 })).unwrap();
        assert_eq!(
            BASE64_STANDARD.decode(&file.base64).unwrap(),
            zpl.as_bytes()
        );
        assert_eq!(
            serde_json::to_value(&file).unwrap(),
            serde_json::json!({ "base64": BASE64_STANDARD.encode(zpl), "extension": "zpl" })
        );

        // 프린터를 고르면 그 프린터의 용지 설정까지 들어간다
        let file = export(serde_json::json!({ "printerId": saved.id })).unwrap();
        let expected = format!("~SD09{zpl}");
        assert_eq!(
            BASE64_STANDARD.decode(file.base64).unwrap(),
            expected.as_bytes()
        );

        assert!(export(serde_json::json!({ "language": "zpl", "dpi": 1 })).is_err());
        assert!(export(serde_json::json!({ "language": "없음", "dpi": 203 })).is_err());
        assert!(export(serde_json::json!({ "printerId": "없음" })).is_err());
    }

    #[test]
    fn saves_only_picked_output_files() {
        let (_dir, store) = store();
        let drivers = registry();
        let picked = PickedPaths::default();
        let to = |path: &str| profile("zpl", serde_json::json!({ "kind": "file", "path": path }));
        assert!(save(&store, &drivers, &picked, to("/tmp/a.prn")).is_err());

        picked.allow("/tmp/a.prn".into());
        let saved = save(&store, &drivers, &picked, to("/tmp/a.prn")).unwrap();

        // 앱을 다시 켠 뒤 이름만 고치는 경우
        let restarted = PickedPaths::default();
        let mut renamed = saved.clone();
        renamed.name = "새 이름".into();
        save(&store, &drivers, &restarted, renamed).unwrap();
        let mut moved = to("/tmp/b.prn");
        moved.id = saved.id;
        assert!(save(&store, &drivers, &restarted, moved).is_err());
    }
}

//! 웹 앱이 쓰는 `labelio-core`. 값의 모양은 데스크톱의 Tauri 명령과 같다(`src/ipc/commands.ts`).
//! 빌드: `npm run build:wasm`

use std::time::Duration;

use js_sys::{Array, JSON, JsString, Object, Reflect, Uint8Array};
use labelio_core::{
    fields::Values,
    language::{self, MediaOptions, check_settings},
    mono::png_data_url_to_mono,
    pages::{PrintPage, prepare_pages, preview},
    printer::chunks,
    registry::{describe_languages, find_language},
    status::{self, Next, Received},
    table,
};
use serde::{Deserialize, Serialize, de::DeserializeOwned};
use wasm_bindgen::prelude::*;

#[wasm_bindgen(typescript_custom_section)]
const TYPES: &str = r#"
import type {
  FieldValues,
  LanguageInfo,
  MediaOptions,
  MonoPreview,
  PrinterStatus,
  PrintPage,
  TableRead,
  TableReadOptions,
} from "../../ipc/commands";
import type { MonoOptions } from "../../model/types";

export interface LanguageSettings {
  language: string;
  dpi: number;
  media?: MediaOptions | null;
  options?: FieldValues | null;
}

export interface MonoBits {
  width: number;
  height: number;
  /** 검정 = 1, 왼쪽 도트가 높은 비트. 줄마다 새 바이트에서 시작하고 남는 비트는 0 */
  data: Uint8Array<ArrayBuffer>;
}

export interface EncodedPages {
  /** 실제로 보내는 장마다 하나. 이어 붙이면 명령 파일이 된다 */
  chunks: Uint8Array<ArrayBuffer>[];
  /** 점 없는 확장자 */
  extension: string;
  /** 라벨 장수 */
  sent: number;
}

/** write를 보내고(비었으면 생략) timeoutMs까지 기다린 결과로 next를 다시 부른다. status가 있으면 끝 */
export type StatusStep =
  | { write: Uint8Array<ArrayBuffer>; timeoutMs: number; status: null }
  | { write: Uint8Array<ArrayBuffer>; timeoutMs: null; status: PrinterStatus };
"#;

#[wasm_bindgen]
extern "C" {
    #[wasm_bindgen(typescript_type = "MonoOptions")]
    pub type JsMonoOptions;
    #[wasm_bindgen(typescript_type = "LanguageSettings")]
    pub type JsSettings;
    #[wasm_bindgen(typescript_type = "PrintPage[]")]
    pub type JsPages;
    #[wasm_bindgen(typescript_type = "TableReadOptions")]
    pub type JsTableOptions;
}

type Result<T> = std::result::Result<T, JsValue>;

#[derive(Serialize, Deserialize)]
struct Settings {
    language: String,
    dpi: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    media: Option<MediaOptions>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    options: Option<Values>,
}

/// 캔버스가 내보낸 PNG를 인쇄와 같은 1비트로 바꾼 미리보기
#[wasm_bindgen(js_name = previewMono, unchecked_return_type = "MonoPreview")]
pub fn preview_mono(png_data_url: &str, options: JsMonoOptions) -> Result<JsValue> {
    to_js(&preview(png_data_url, from_js(&options)?).map_err(error)?)
}

/// 1비트 그림 그대로. 이 크레이트에 없는 프린터 언어(님봇)가 쓴다
#[wasm_bindgen(js_name = monoBits, unchecked_return_type = "MonoBits")]
pub fn mono_bits(png_data_url: &str, options: JsMonoOptions) -> Result<JsValue> {
    let bitmap = png_data_url_to_mono(png_data_url, from_js(&options)?).map_err(error)?;
    object([
        ("width", bitmap.width.into()),
        ("height", bitmap.height.into()),
        ("data", bytes(&bitmap.data)),
    ])
}

#[wasm_bindgen(js_name = listLanguages, unchecked_return_type = "LanguageInfo[]")]
pub fn list_languages() -> Result<JsValue> {
    to_js(&describe_languages(&language::builtin()))
}

/// 프린터를 저장하기 전에 검사하고 빈 칸을 정리한다
#[wasm_bindgen(js_name = checkLanguage, unchecked_return_type = "LanguageSettings")]
pub fn check_language(settings: JsSettings) -> Result<JsValue> {
    let mut given: Settings = from_js(&settings)?;
    let languages = language::builtin();
    (given.media, given.options) = checked(&languages, &mut given)?.1.into_saved();
    to_js(&given)
}

/// 인쇄할 명령. 장수 검사와 1비트 변환까지 데스크톱과 같다
#[wasm_bindgen(unchecked_return_type = "EncodedPages")]
pub fn encode(settings: JsSettings, pages: JsPages, options: JsMonoOptions) -> Result<JsValue> {
    let languages = language::builtin();
    let (language, settings) = checked(&languages, &mut from_js(&settings)?)?;
    let pages: Vec<PrintPage> = from_js(&pages)?;
    let (jobs, sent) = prepare_pages(&pages, from_js(&options)?).map_err(error)?;
    let (chunks, extension) = chunks(language, &jobs, &settings).map_err(error)?;
    let chunks: Array = chunks.iter().map(|chunk| bytes(chunk)).collect();
    object([
        ("chunks", chunks.into()),
        ("extension", extension.into()),
        ("sent", sent.into()),
    ])
}

/// 상태를 묻는 한 번의 대화
#[wasm_bindgen]
pub struct StatusSession(status::StatusSession);

#[wasm_bindgen(js_name = startStatus)]
pub fn start_status(language: &str) -> Result<StatusSession> {
    let languages = language::builtin();
    find_language(&languages, language).map_err(error)?;
    let language = languages.into_iter().find(|l| l.id() == language);
    let session = status::StatusSession::new(language.expect("바로 위에서 찾았다"));
    Ok(StatusSession(session.map_err(error)?))
}

#[wasm_bindgen]
impl StatusSession {
    /// 첫 호출은 인자 없이. 그다음부터는 받은 바이트를 넘긴다.
    /// 빈 배열은 상대가 닫은 것, null은 시간 초과다
    #[wasm_bindgen(unchecked_return_type = "StatusStep")]
    pub fn next(
        &mut self,
        #[wasm_bindgen(unchecked_optional_param_type = "Uint8Array | null")] received: JsValue,
        #[wasm_bindgen(js_name = elapsedMs, unchecked_optional_param_type = "number")]
        elapsed_ms: JsValue,
    ) -> Result<JsValue> {
        let received = if received.is_undefined() {
            None
        } else if received.is_null() {
            Some(Received::TimedOut)
        } else {
            let bytes = Uint8Array::new(&received).to_vec();
            Some(if bytes.is_empty() {
                Received::Closed
            } else {
                // 음수나 NaN이면 0으로 본다
                let elapsed = Duration::from_millis(elapsed_ms.as_f64().unwrap_or_default() as u64);
                Received::Data { bytes, elapsed }
            })
        };
        let step = self.0.next(received);
        let (timeout, status) = match step.next {
            Next::Read(timeout) => ((timeout.as_millis() as f64).into(), JsValue::NULL),
            Next::Done(status) => (JsValue::NULL, to_js(&status)?),
        };
        object([
            ("write", bytes(&step.write)),
            ("timeoutMs", timeout),
            ("status", status),
        ])
    }
}

/// 사용자가 고른 표 파일을 읽는다
#[wasm_bindgen(js_name = readTable, unchecked_return_type = r#"Omit<TableRead, "path">"#)]
pub fn read_table(
    bytes: &[u8],
    #[wasm_bindgen(js_name = fileName)] file_name: &str,
    options: JsTableOptions,
) -> Result<JsValue> {
    to_js(&table::read(bytes, file_name, &from_js(&options)?).map_err(error)?)
}

/// 읽을 수 있는 표 파일의 확장자 (점 없음)
#[wasm_bindgen(js_name = tableExtensions)]
pub fn table_extensions() -> Vec<String> {
    table::extensions().into_iter().map(Into::into).collect()
}

fn checked<'a>(
    languages: &'a [Box<dyn language::Language>],
    given: &mut Settings,
) -> Result<(&'a dyn language::Language, language::PrintSettings)> {
    let language = find_language(languages, &given.language).map_err(error)?;
    language
        .capabilities()
        .check_dpi(given.dpi)
        .map_err(error)?;
    let (media, options) = (given.media.take(), given.options.take());
    let settings = check_settings(language, given.dpi, media, options).map_err(error)?;
    Ok((language, settings))
}

/// Tauri와 같은 JSON을 거쳐 undefined, 정수, null이 데스크톱과 똑같이 다뤄지게 한다
fn from_js<T: DeserializeOwned>(value: &JsValue) -> Result<T> {
    let json = JSON::stringify(value).map(String::from)?;
    serde_json::from_str(&json).map_err(|e| error(format!("값의 모양이 맞지 않습니다: {e}")))
}

fn to_js(value: &impl Serialize) -> Result<JsValue> {
    let json = serde_json::to_string(value).map_err(|e| error(e.to_string()))?;
    JSON::parse(&json)
}

fn object<const N: usize>(entries: [(&str, JsValue); N]) -> Result<JsValue> {
    let object = Object::new();
    for (key, value) in entries {
        Reflect::set(&object, &JsString::from(key), &value)?;
    }
    Ok(object.into())
}

fn bytes(data: &[u8]) -> JsValue {
    Uint8Array::from(data).into()
}

fn error(message: String) -> JsValue {
    js_sys::Error::new(&message).into()
}

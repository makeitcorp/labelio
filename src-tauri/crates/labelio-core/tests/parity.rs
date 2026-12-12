//! 데스크톱과 웹이 같은 결과를 내는지 본다. 같은 `parity.json`을 여기서는 네이티브로,
//! `labelio-wasm/parity.test.mjs`에서는 WASM으로 계산해 맞춘다.
//! 결과를 일부러 바꿨으면 `UPDATE_PARITY=1 cargo test -p labelio-core --test parity`

use std::path::Path;

use base64::{Engine, prelude::BASE64_STANDARD as BASE64};
use labelio_core::{
    language::{self, check_settings},
    mono::{MonoOptions, png_data_url_to_mono},
    pages::{PrintPage, prepare_pages, preview},
    printer::chunks,
    registry::{describe_languages, find_language},
    table,
};
use serde_json::{Value, json};

#[test]
fn native_results_match_the_shared_file() {
    let path = Path::new(env!("CARGO_MANIFEST_DIR")).join("../labelio-wasm/parity.json");
    let update = std::env::var_os("UPDATE_PARITY").is_some();
    let mut file: Value = if update {
        json!({ "cases": cases() })
    } else {
        serde_json::from_str(&std::fs::read_to_string(&path).unwrap()).unwrap()
    };
    for case in file["cases"].as_array_mut().unwrap() {
        let result = match run(case["call"].as_str().unwrap(), &case["args"]) {
            Ok(value) => json!({ "ok": value }),
            Err(message) => json!({ "error": message }),
        };
        if update {
            case["result"] = result;
        } else {
            assert_eq!(result, case["result"], "{}", case["name"]);
        }
    }
    if update {
        std::fs::write(&path, serde_json::to_string_pretty(&file).unwrap() + "\n").unwrap();
    }
}

/// 이름과 인자는 WASM 함수와 같다. 바이트는 base64로 적는다
fn run(call: &str, args: &Value) -> Result<Value, String> {
    fn arg<T: serde::de::DeserializeOwned>(value: &Value) -> T {
        serde_json::from_value(value.clone()).unwrap()
    }
    let languages = language::builtin();
    Ok(match call {
        "previewMono" => json!(preview(&arg::<String>(&args[0]), arg(&args[1]))?),
        "monoBits" => {
            let options: MonoOptions = arg(&args[1]);
            let bitmap = png_data_url_to_mono(&arg::<String>(&args[0]), options)?;
            json!({
                "width": bitmap.width, "height": bitmap.height,
                "data": BASE64.encode(bitmap.data)
            })
        }
        "listLanguages" => json!(describe_languages(&languages)),
        "encode" => {
            let given = &args[0];
            let language = find_language(&languages, given["language"].as_str().unwrap())?;
            let settings = check_settings(
                language,
                arg(&given["dpi"]),
                arg(&given["media"]),
                arg(&given["options"]),
            )?;
            let pages: Vec<PrintPage> = arg(&args[1]);
            let (jobs, sent) = prepare_pages(&pages, arg(&args[2]))?;
            let (chunks, extension) = chunks(language, &jobs, &settings)?;
            let chunks: Vec<String> = chunks.iter().map(|c| BASE64.encode(c)).collect();
            json!({ "chunks": chunks, "extension": extension, "sent": sent })
        }
        "readTable" => {
            let bytes = BASE64.decode(args[0].as_str().unwrap()).unwrap();
            json!(table::read(
                &bytes,
                &arg::<String>(&args[1]),
                &arg(&args[2])
            )?)
        }
        _ => panic!("모르는 호출: {call}"),
    })
}

fn cases() -> Value {
    let label = gradient();
    let plain = json!({ "threshold": 128, "dither": false });
    let dither = json!({ "threshold": 110, "dither": true });
    let zpl = json!({
        "language": "zpl", "dpi": 300, "options": null,
        "media": { "kind": "mark", "density": 12, "speed": 4 }
    });
    let tspl = json!({
        "language": "tspl", "dpi": 203, "options": { "direction": "1" },
        "media": { "kind": "gap", "gapMm": 2.5 }
    });
    let pages = json!([
        { "pngDataUrl": label, "copies": 3 },
        { "pngDataUrl": label, "copies": 1 }
    ]);
    let none = json!([{ "pngDataUrl": label, "copies": 0 }]);
    let (korean, _, _) = encoding_rs::EUC_KR.encode("이름;수량\n가나다;3\n;\n라마;\"1;2\"\n");
    let case =
        |name: &str, call: &str, args: Value| json!({ "name": name, "call": call, "args": args });
    json!([
        case("언어 목록", "listLanguages", json!([])),
        case("기준값", "previewMono", json!([label, plain])),
        case("디더링", "previewMono", json!([label, dither])),
        case("1비트 그림", "monoBits", json!([label, dither])),
        case("ZPL", "encode", json!([zpl, pages, plain])),
        case("TSPL", "encode", json!([tspl, pages, dither])),
        case("장수 0", "encode", json!([zpl, none, plain])),
        case(
            "깨진 그림",
            "previewMono",
            json!(["data:image/png;base64,AAAA", plain])
        ),
        case(
            "CP949 CSV",
            "readTable",
            json!([BASE64.encode(korean), "표.csv", {}])
        ),
        case(
            "엑셀",
            "readTable",
            json!([BASE64.encode(workbook()), "표.xlsx", {}])
        ),
        case("모르는 파일", "readTable", json!(["", "표.pdf", {}])),
    ])
}

/// 색과 투명도가 고루 섞인 그림. 폭은 일부러 8의 배수가 아니다
fn gradient() -> String {
    let (width, height) = (61u32, 24u32);
    let pixels: Vec<u8> = (0..width * height)
        .flat_map(|i| {
            let (x, y) = (i % width, i / width);
            [x * 4, y * 10, (x * y) % 256, 255 - (x + y) * 2].map(|v| v as u8)
        })
        .collect();
    let mut out = Vec::new();
    let mut encoder = png::Encoder::new(&mut out, width, height);
    encoder.set_color(png::ColorType::Rgba);
    encoder.set_depth(png::BitDepth::Eight);
    let mut writer = encoder.write_header().unwrap();
    writer.write_image_data(&pixels).unwrap();
    writer.finish().unwrap();
    format!("data:image/png;base64,{}", BASE64.encode(out))
}

fn workbook() -> Vec<u8> {
    let mut book = rust_xlsxwriter::Workbook::new();
    let sheet = book.add_worksheet();
    let date = rust_xlsxwriter::Format::new().set_num_format("yyyy-mm-dd");
    sheet.write_row(0, 0, ["이름", "수량", "날짜"]).unwrap();
    sheet.write_string(1, 0, "가나다").unwrap();
    sheet.write_number(1, 1, 1234.5).unwrap();
    sheet
        .write_number_with_format(1, 2, 46000.0, &date)
        .unwrap();
    book.save_to_buffer().unwrap()
}

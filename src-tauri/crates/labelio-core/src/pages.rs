//! 화면이 보낸 라벨 그림을 인쇄할 장으로 바꾼다.

use serde::{Deserialize, Serialize};

use crate::{
    mono::{MonoOptions, png_data_url_to_mono},
    printer::PrintJob,
};

/// 장수 칸에 잘못 친 큰 수로 라벨을 다 쓰지 않게 막는다
const MAX_COPIES: u32 = 999;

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

pub fn preview(png_data_url: &str, options: MonoOptions) -> Result<MonoPreview, String> {
    let bitmap = png_data_url_to_mono(png_data_url, options)?;
    Ok(MonoPreview {
        width: bitmap.width,
        height: bitmap.height,
        png_data_url: bitmap.to_png_data_url()?,
        black_ratio: bitmap.black_ratio(),
    })
}

/// 뒤쪽 장이 잘못됐는데 앞 장이 먼저 인쇄되는 일이 없게, 연결하기 전에 전부 변환한다
pub fn prepare_pages(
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
    use crate::mono::MonoBitmap;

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

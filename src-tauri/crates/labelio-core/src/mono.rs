//! 캔버스 PNG -> 1비트 비트맵. 미리보기, ZPL 내보내기, 인쇄가 모두 이 변환만 쓴다.

use std::io::Cursor;

use base64::{Engine, engine::general_purpose::STANDARD as BASE64};
use serde::Deserialize;

const PNG_DATA_URL_PREFIX: &str = "data:image/png;base64,";
/// ZPL의 ^PW, ^LL 상한
const MAX_SIDE: u32 = 32_000;
/// 600dpi 4x39인치 라벨까지 들어가는 크기. 잘못된 입력이 메모리를 다 쓰지 않게 막는다
const MAX_PIXELS: u64 = 64_000_000;

#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MonoOptions {
    /// 이 값보다 어두운 픽셀이 검정
    pub threshold: u8,
    /// Floyd-Steinberg 디더링
    pub dither: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MonoBitmap {
    pub width: u32,
    pub height: u32,
    /// 검정 = 1, 왼쪽 픽셀이 높은 비트. 줄 끝은 바이트 단위까지 0(흰색)으로 채운다
    pub data: Vec<u8>,
}

impl MonoBitmap {
    pub fn bytes_per_row(&self) -> usize {
        self.width.div_ceil(8) as usize
    }

    pub fn black_ratio(&self) -> f64 {
        let black: u64 = self.data.iter().map(|b| u64::from(b.count_ones())).sum();
        black as f64 / (f64::from(self.width) * f64::from(self.height))
    }

    pub fn to_png_data_url(&self) -> Result<String, String> {
        let fail = |e: png::EncodingError| format!("미리보기 그림을 만들지 못했습니다: {e}");
        // 1비트 회색조 PNG는 0이 검정이라 뒤집는다
        let inverted: Vec<u8> = self.data.iter().map(|b| !b).collect();
        let mut out = Vec::new();
        let mut encoder = png::Encoder::new(&mut out, self.width, self.height);
        encoder.set_color(png::ColorType::Grayscale);
        encoder.set_depth(png::BitDepth::One);
        let mut writer = encoder.write_header().map_err(fail)?;
        writer.write_image_data(&inverted).map_err(fail)?;
        writer.finish().map_err(fail)?;
        Ok(format!("{PNG_DATA_URL_PREFIX}{}", BASE64.encode(out)))
    }
}

pub fn png_data_url_to_mono(data_url: &str, options: MonoOptions) -> Result<MonoBitmap, String> {
    let (width, height, luma) = decode_luma(data_url)?;
    Ok(luma_to_mono(width, height, &luma, options))
}

/// 투명한 부분은 흰 종이 위에 얹은 것으로 계산한 휘도
fn decode_luma(data_url: &str) -> Result<(u32, u32, Vec<u8>), String> {
    let encoded = data_url
        .strip_prefix(PNG_DATA_URL_PREFIX)
        .ok_or("라벨 그림이 PNG 형식이 아닙니다.")?;
    let bytes = BASE64
        .decode(encoded)
        .map_err(|e| format!("라벨 그림 데이터가 깨졌습니다: {e}"))?;

    let fail = |e: png::DecodingError| format!("라벨 그림을 읽지 못했습니다: {e}");
    let mut decoder = png::Decoder::new(Cursor::new(bytes));
    decoder.set_transformations(png::Transformations::normalize_to_color8());
    let mut reader = decoder.read_info().map_err(fail)?;
    let (width, height) = reader.info().size();
    if width > MAX_SIDE || height > MAX_SIDE || u64::from(width) * u64::from(height) > MAX_PIXELS {
        return Err(format!("라벨 그림이 너무 큽니다 ({width} x {height}도트)."));
    }
    let size = reader
        .output_buffer_size()
        .ok_or("라벨 그림이 너무 큽니다.")?;
    let mut pixels = vec![0; size];
    let info = reader.next_frame(&mut pixels).map_err(fail)?;
    pixels.truncate(info.buffer_size());

    let luma = match info.color_type {
        png::ColorType::Grayscale => pixels,
        png::ColorType::GrayscaleAlpha => pixels
            .as_chunks::<2>()
            .0
            .iter()
            .map(|p| over_white(u32::from(p[0]) * 1000, p[1]))
            .collect(),
        png::ColorType::Rgb => pixels
            .as_chunks::<3>()
            .0
            .iter()
            .map(|p| over_white(weighted(p), 255))
            .collect(),
        png::ColorType::Rgba => pixels
            .as_chunks::<4>()
            .0
            .iter()
            .map(|p| over_white(weighted(p), p[3]))
            .collect(),
        png::ColorType::Indexed => return Err("지원하지 않는 PNG 형식입니다.".into()),
    };
    Ok((width, height, luma))
}

/// BT.601 휘도 x 1000
fn weighted(p: &[u8]) -> u32 {
    u32::from(p[0]) * 299 + u32::from(p[1]) * 587 + u32::from(p[2]) * 114
}

fn over_white(luma_x1000: u32, alpha: u8) -> u8 {
    let a = u32::from(alpha);
    ((luma_x1000 * a + 255_000 * (255 - a) + 127_500) / 255_000) as u8
}

fn luma_to_mono(width: u32, height: u32, luma: &[u8], options: MonoOptions) -> MonoBitmap {
    let mut bitmap = MonoBitmap {
        width,
        height,
        data: vec![0; width.div_ceil(8) as usize * height as usize],
    };
    let stride = bitmap.bytes_per_row();
    let w = width as usize;
    let threshold = i32::from(options.threshold);

    // 오차는 1/16 단위 정수로 나른다. 실수를 안 써서 어느 컴퓨터에서나 결과가 같다.
    // 앞뒤로 한 칸씩 여유를 둬 가장자리 검사를 없앤다
    let mut error = vec![0i32; w + 2];
    let mut next_error = vec![0i32; w + 2];

    for (y, row) in luma.chunks_exact(w).enumerate() {
        for (x, &value) in row.iter().enumerate() {
            let value = i32::from(value) + error[x + 1] / 16;
            let black = value < threshold;
            if black {
                bitmap.data[y * stride + x / 8] |= 0x80 >> (x % 8);
            }
            if options.dither {
                let diff = value - if black { 0 } else { 255 };
                error[x + 2] += diff * 7;
                next_error[x] += diff * 3;
                next_error[x + 1] += diff * 5;
                next_error[x + 2] += diff;
            }
        }
        std::mem::swap(&mut error, &mut next_error);
        next_error.fill(0);
    }
    bitmap
}

#[cfg(test)]
mod tests {
    use super::*;

    const PLAIN: MonoOptions = MonoOptions {
        threshold: 128,
        dither: false,
    };
    const DITHER: MonoOptions = MonoOptions {
        threshold: 128,
        dither: true,
    };

    fn png_url(width: u32, height: u32, color: png::ColorType, pixels: &[u8]) -> String {
        let mut out = Vec::new();
        let mut encoder = png::Encoder::new(&mut out, width, height);
        encoder.set_color(color);
        encoder.set_depth(png::BitDepth::Eight);
        let mut writer = encoder.write_header().unwrap();
        writer.write_image_data(pixels).unwrap();
        writer.finish().unwrap();
        format!("{PNG_DATA_URL_PREFIX}{}", BASE64.encode(out))
    }

    #[test]
    fn threshold_boundary_is_exclusive() {
        let url = png_url(4, 1, png::ColorType::Grayscale, &[0, 127, 128, 255]);
        let mono = png_data_url_to_mono(&url, PLAIN).unwrap();
        assert_eq!(mono.data, [0b1100_0000]);
        assert_eq!(mono.black_ratio(), 0.5);

        // 임계값 255여도 흰 종이는 흰색, 0이면 검정이 하나도 없다
        let at = |threshold| MonoOptions {
            threshold,
            dither: false,
        };
        assert_eq!(
            png_data_url_to_mono(&url, at(255)).unwrap().data,
            [0b1110_0000]
        );
        assert_eq!(png_data_url_to_mono(&url, at(0)).unwrap().data, [0]);
    }

    #[test]
    fn transparent_pixels_are_white() {
        // 투명 검정, 불투명 검정, 거의 투명한 검정, 거의 불투명한 검정
        let pixels = [0, 0, 0, 0, 0, 0, 0, 255, 0, 0, 0, 60, 0, 0, 0, 200];
        let url = png_url(4, 1, png::ColorType::Rgba, &pixels);
        let mono = png_data_url_to_mono(&url, PLAIN).unwrap();
        assert_eq!(mono.data, [0b0101_0000]);
    }

    #[test]
    fn color_uses_luminance() {
        // 빨강 76, 초록 150, 파랑 29
        let url = png_url(
            3,
            1,
            png::ColorType::Rgb,
            &[255, 0, 0, 0, 255, 0, 0, 0, 255],
        );
        assert_eq!(
            decode_luma(&url).unwrap(),
            (3, 1, vec![76, 150, 29]),
            "BT.601"
        );
    }

    #[test]
    fn dithering_is_deterministic_and_keeps_density() {
        let url = png_url(64, 64, png::ColorType::Grayscale, &[191; 64 * 64]);
        let first = png_data_url_to_mono(&url, DITHER).unwrap();
        assert_eq!(first, png_data_url_to_mono(&url, DITHER).unwrap());
        assert!(
            (first.black_ratio() - 0.25).abs() < 0.02,
            "{}",
            first.black_ratio()
        );

        // 임계값만 쓰면 전부 흰색
        assert_eq!(
            png_data_url_to_mono(&url, PLAIN).unwrap().black_ratio(),
            0.0
        );
    }

    #[test]
    fn dithering_known_pattern_and_pure_colors() {
        // 오차 배분(7, 3, 5, 1)/16을 손으로 따라간 값
        let url = png_url(4, 2, png::ColorType::Grayscale, &[100; 8]);
        let mono = png_data_url_to_mono(&url, DITHER).unwrap();
        assert_eq!(mono.data, [0b1011_0000, 0b1010_0000]);

        let url = png_url(4, 1, png::ColorType::Grayscale, &[0, 255, 0, 255]);
        let mono = png_data_url_to_mono(&url, DITHER).unwrap();
        assert_eq!(mono.data, [0b1010_0000]);
    }

    #[test]
    fn preview_png_round_trips() {
        let pixels = [0, 255, 0, 255, 255, 0, 0, 0, 255, 0];
        let url = png_url(10, 1, png::ColorType::Grayscale, &pixels);
        let mono = png_data_url_to_mono(&url, PLAIN).unwrap();
        assert_eq!(mono.data, [0b1010_0111, 0b0100_0000]);
        let preview = mono.to_png_data_url().unwrap();
        assert_eq!(png_data_url_to_mono(&preview, PLAIN).unwrap(), mono);
    }

    #[test]
    fn rejects_bad_input() {
        for bad in [
            "",
            "data:image/jpeg;base64,AAAA",
            "data:image/png;base64,***",
            "data:image/png;base64,AAAA",
        ] {
            assert!(png_data_url_to_mono(bad, PLAIN).is_err(), "{bad}");
        }
    }
}

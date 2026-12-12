//! 글자 파일(CSV, TSV, TXT) 읽기

use std::cmp::Ordering;

use encoding_rs::{EUC_KR, Encoding, UTF_8, UTF_16BE, UTF_16LE};
use serde::{Deserialize, Serialize};

use super::{MAX_ROWS, TableKind, TableRead, TableReadOptions, normalize_newlines, shape};

/// 구분자를 고를 때 살펴볼 줄 수
const SAMPLE_RECORDS: usize = 20;
const GARBLED: &str = "읽지 못한 글자가 있습니다. 글자가 깨져 보이면 인코딩을 바꿔 보세요.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum TextEncoding {
    #[serde(rename = "utf-8")]
    Utf8,
    #[serde(rename = "euc-kr")]
    EucKr,
    #[serde(rename = "utf-16le")]
    Utf16Le,
    #[serde(rename = "utf-16be")]
    Utf16Be,
}

impl TextEncoding {
    fn codec(self) -> &'static Encoding {
        match self {
            Self::Utf8 => UTF_8,
            // CP949에만 있는 글자까지 들어 있는 표다
            Self::EucKr => EUC_KR,
            Self::Utf16Le => UTF_16LE,
            Self::Utf16Be => UTF_16BE,
        }
    }

    fn detect(bytes: &[u8]) -> Self {
        match Encoding::for_bom(bytes) {
            Some((codec, _)) if codec == UTF_16LE => Self::Utf16Le,
            Some((codec, _)) if codec == UTF_16BE => Self::Utf16Be,
            Some(_) => Self::Utf8,
            None if std::str::from_utf8(bytes).is_ok() => Self::Utf8,
            None => Self::EucKr,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum Delimiter {
    #[serde(rename = ",")]
    Comma,
    #[serde(rename = "\t")]
    Tab,
    #[serde(rename = ";")]
    Semicolon,
    #[serde(rename = "|")]
    Pipe,
}

impl Delimiter {
    const ALL: [Self; 4] = [Self::Comma, Self::Tab, Self::Semicolon, Self::Pipe];

    fn byte(self) -> u8 {
        match self {
            Self::Comma => b',',
            Self::Tab => b'\t',
            Self::Semicolon => b';',
            Self::Pipe => b'|',
        }
    }

    /// 칸 수가 가장 고르게, 그다음으로 가장 많이 나오는 구분자
    fn detect(text: &str, extension: &str) -> Self {
        let fallback = if extension == "tsv" {
            Self::Tab
        } else {
            Self::Comma
        };
        Self::ALL
            .into_iter()
            .filter_map(|delimiter| Some((delimiter, delimiter.score(text)?)))
            // 같은 점수면 앞에 적은 구분자를 쓴다
            .reduce(|best, next| {
                if compare(next.1, best.1) == Ordering::Greater {
                    next
                } else {
                    best
                }
            })
            .map_or(fallback, |(delimiter, _)| delimiter)
    }

    /// (같은 칸 수인 줄의 비율, 그 칸 수). 나뉘지 않으면 없음
    fn score(self, text: &str) -> Option<(f64, usize)> {
        let counts: Vec<usize> = records(text, self)
            .filter_map(Result::ok)
            .take(SAMPLE_RECORDS)
            .map(|record| record.len())
            .collect();
        let same = |n: usize| counts.iter().filter(|c| **c == n).count();
        let common = counts.iter().copied().max_by_key(|n| (same(*n), *n))?;
        (common > 1).then(|| (same(common) as f64 / counts.len() as f64, common))
    }
}

fn compare(a: (f64, usize), b: (f64, usize)) -> Ordering {
    a.0.total_cmp(&b.0).then(a.1.cmp(&b.1))
}

pub fn read(
    bytes: &[u8],
    extension: &str,
    options: &TableReadOptions,
) -> Result<TableRead, String> {
    let encoding = options
        .encoding
        .unwrap_or_else(|| TextEncoding::detect(bytes));
    let (text, had_errors) = encoding.codec().decode_without_bom_handling(bytes);
    let mut warnings = Vec::new();
    // 잘못된 UTF-16은 오류 없이 NUL이 섞인 글자로 풀린다
    if had_errors || text.contains('\0') {
        warnings.push(GARBLED.to_owned());
    }

    let skip_rows = options.skip_rows.unwrap_or(0);
    let text = skip_lines(text.trim_start_matches('\u{FEFF}'), skip_rows);
    let delimiter = options
        .delimiter
        .unwrap_or_else(|| Delimiter::detect(text, extension));
    let header_row = options.header_row.unwrap_or(true);
    let table = shape(records(text, delimiter), header_row, MAX_ROWS)?;

    Ok(TableRead {
        path: String::new(),
        file_name: String::new(),
        kind: TableKind::Csv,
        sheets: Vec::new(),
        sheet: None,
        encoding: Some(encoding),
        delimiter: Some(delimiter),
        header_row,
        skip_rows,
        truncated: table.truncated(),
        columns: table.columns,
        rows: table.rows,
        total_rows: table.total_rows,
        warnings,
    })
}

/// 표 위에 붙은 제목 줄은 따옴표가 안 맞을 수 있어, CSV로 풀기 전에 줄째로 버린다
fn skip_lines(mut text: &str, count: usize) -> &str {
    for _ in 0..count {
        let Some(end) = text.find(['\r', '\n']) else {
            return "";
        };
        let width = if text[end..].starts_with("\r\n") {
            2
        } else {
            1
        };
        text = &text[end + width..];
    }
    text
}

fn records(text: &str, delimiter: Delimiter) -> impl Iterator<Item = Result<Vec<String>, String>> {
    csv::ReaderBuilder::new()
        .has_headers(false)
        .flexible(true)
        .delimiter(delimiter.byte())
        .from_reader(text.as_bytes())
        .into_records()
        .map(|record| {
            record
                .map(|record| record.iter().map(normalize_newlines).collect())
                .map_err(|e| format!("표를 읽지 못했습니다. ({e})"))
        })
}

#[cfg(test)]
mod tests {
    use super::*;

    const KOREAN: &str = "이름,수량\n똠방각하,3\n";

    fn auto(bytes: &[u8]) -> TableRead {
        read(bytes, "csv", &TableReadOptions::default()).unwrap()
    }

    fn with(text: &str, options: TableReadOptions) -> TableRead {
        read(text.as_bytes(), "csv", &options).unwrap()
    }

    fn utf16(text: &str, to_bytes: fn(u16) -> [u8; 2]) -> Vec<u8> {
        format!("\u{FEFF}{text}")
            .encode_utf16()
            .flat_map(to_bytes)
            .collect()
    }

    #[test]
    fn detects_encodings() {
        let (cp949, _, had_errors) = EUC_KR.encode(KOREAN);
        assert!(!had_errors);
        // "똠"은 EUC-KR에는 없고 CP949에만 있다
        assert!(cp949.windows(2).any(|pair| pair == [0x8C, 0x63]));

        let cases = [
            (KOREAN.as_bytes().to_vec(), TextEncoding::Utf8),
            (format!("\u{FEFF}{KOREAN}").into_bytes(), TextEncoding::Utf8),
            (cp949.into_owned(), TextEncoding::EucKr),
            (utf16(KOREAN, u16::to_le_bytes), TextEncoding::Utf16Le),
            (utf16(KOREAN, u16::to_be_bytes), TextEncoding::Utf16Be),
        ];
        for (bytes, encoding) in cases {
            let table = auto(&bytes);
            assert_eq!(table.encoding, Some(encoding));
            assert_eq!(table.columns, ["이름", "수량"], "{encoding:?}");
            assert_eq!(table.rows, [["똠방각하", "3"]], "{encoding:?}");
            assert!(table.warnings.is_empty(), "{encoding:?}");
        }
    }

    #[test]
    fn warns_when_chosen_encoding_is_wrong() {
        let (cp949, ..) = EUC_KR.encode(KOREAN);
        let options = TableReadOptions {
            encoding: Some(TextEncoding::Utf8),
            ..Default::default()
        };
        let table = read(&cp949, "csv", &options).unwrap();
        assert_eq!(table.encoding, Some(TextEncoding::Utf8));
        assert_eq!(table.warnings, [GARBLED]);
    }

    #[test]
    fn detects_delimiters() {
        let cases = [
            ("a,b\n1,2", Delimiter::Comma),
            // 주소 안의 쉼표에 속지 않는다
            ("이름\t주소\n가\t서울, 중구, 1\n나\t부산, 2", Delimiter::Tab),
            ("품목;값\n가;1,5\n나;2,5", Delimiter::Semicolon),
            ("a|b|c\n1|2|3", Delimiter::Pipe),
            ("\"a;b\",c\n\"1;2\",3", Delimiter::Comma),
            ("이름\n가\n나", Delimiter::Comma),
        ];
        for (text, delimiter) in cases {
            assert_eq!(Delimiter::detect(text, "csv"), delimiter, "{text}");
        }
        assert_eq!(Delimiter::detect("이름\n가", "tsv"), Delimiter::Tab);
        assert_eq!(auto(b"a;b\n1;2").rows, [["1", "2"]]);
    }

    #[test]
    fn keeps_line_breaks_and_quotes_inside_cells() {
        let table =
            auto("이름,비고\r\n\"가\r\n나\",\"큰 \"\"따옴표\"\", 쉼표\"\r\n다,라".as_bytes());
        assert_eq!(
            table.rows,
            [["가\n나", "큰 \"따옴표\", 쉼표"], ["다", "라"]]
        );
    }

    #[test]
    fn reads_without_header() {
        let table = with(
            "001,가\n002,나",
            TableReadOptions {
                header_row: Some(false),
                ..Default::default()
            },
        );
        assert_eq!(table.columns, ["열 1", "열 2"]);
        assert_eq!(table.rows, [["001", "가"], ["002", "나"]]);
        assert!(!table.header_row);
    }

    #[test]
    fn skips_title_lines() {
        let options = |skip| TableReadOptions {
            skip_rows: Some(skip),
            ..Default::default()
        };
        let text = "\"닫히지 않은 제목\r\n\r\n이름,번호\r\n가,1\r\n";
        let table = with(text, options(2));
        assert_eq!(table.columns, ["이름", "번호"]);
        assert_eq!(table.rows, [["가", "1"]]);
        assert_eq!(table.skip_rows, 2);

        assert!(read(text.as_bytes(), "csv", &options(99)).is_err());
        assert!(read(b"", "csv", &TableReadOptions::default()).is_err());
    }

    #[test]
    fn returns_only_the_first_rows_of_a_long_file() {
        let body: String = (1..=MAX_ROWS + 7).map(|n| format!("{n},x\n")).collect();
        let table = auto(format!("번호,값\n{body}").as_bytes());
        assert_eq!(table.rows.len(), MAX_ROWS);
        assert_eq!(table.total_rows, MAX_ROWS + 7);
        assert!(table.truncated);
    }
}

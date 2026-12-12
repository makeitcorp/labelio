//! 엑셀 파일 읽기. 엑셀 화면에 보이는 글자에 가깝게 바꾼다.

use std::io::Cursor;

use calamine::{
    Data, ExcelDateTime, Ods, OdsError, Range, Reader, SheetType, SheetVisible, Sheets, StyleRange,
    Xls, XlsError, Xlsx, XlsxError,
};

use super::{MAX_ROWS, TableKind, TableRead, TableReadOptions, normalize_newlines, shape};

const ZIP_MAGIC: &[u8] = b"PK";
const OLE_MAGIC: &[u8] = &[0xD0, 0xCF, 0x11, 0xE0];

const LEADING_ZERO: &str =
    "엑셀 숫자 칸은 앞자리 0이 사라질 수 있습니다. 필요하면 엑셀에서 텍스트 서식으로 바꿔 주세요.";
const RAW_NUMBER: &str = "일부 숫자는 엑셀에 보이는 모양과 다를 수 있습니다(예: 10% -> 0.1, 앞자리 0). 필요하면 엑셀에서 텍스트 서식으로 바꿔 주세요.";
const ERROR_CELL: &str =
    "엑셀 수식 오류(#N/A 등)가 든 칸이 있습니다. 그대로 인쇄되니 확인해 주세요.";

type Book<'a> = Sheets<Cursor<&'a [u8]>>;

pub fn read(
    bytes: &[u8],
    extension: &str,
    options: &TableReadOptions,
) -> Result<TableRead, String> {
    let mut book = open(bytes, extension)?;
    let sheets = sheet_names(&book);
    let sheet = match &options.sheet {
        Some(name) if sheets.contains(name) => name.clone(),
        Some(name) => return Err(format!("\"{name}\" 시트를 찾지 못했습니다.")),
        None => sheets.first().cloned().ok_or("읽을 시트가 없습니다.")?,
    };
    let range = book
        .worksheet_range(&sheet)
        .map_err(|e| format!("\"{sheet}\" 시트를 읽지 못했습니다. ({e})"))?;
    // calamine은 xlsx에서만 서식을 읽는다
    let styles = match &mut book {
        Sheets::Xlsx(book) => book.worksheet_style(&sheet).ok(),
        _ => None,
    };

    let skip_rows = options.skip_rows.unwrap_or(0);
    let header_row = options.header_row.unwrap_or(true);
    let mut notes = Notes::default();
    let table = shape(
        records(&range, styles.as_ref(), skip_rows, &mut notes),
        header_row,
        MAX_ROWS,
    )?;

    Ok(TableRead {
        path: String::new(),
        file_name: String::new(),
        kind: TableKind::Excel,
        sheets,
        sheet: Some(sheet),
        encoding: None,
        delimiter: None,
        header_row,
        skip_rows,
        truncated: table.truncated(),
        columns: table.columns,
        rows: table.rows,
        total_rows: table.total_rows,
        warnings: notes.warnings(),
    })
}

/// 확장자와 속이 다른 파일이 흔해 앞 몇 바이트로 형식을 가린다
fn open<'a>(bytes: &'a [u8], extension: &str) -> Result<Book<'a>, String> {
    let reader = || Cursor::new(bytes);
    if bytes.starts_with(ZIP_MAGIC) {
        if extension == "ods" {
            return Ods::new(reader()).map(Sheets::Ods).map_err(|e| match e {
                OdsError::Password => locked(),
                e => broken(e),
            });
        }
        return Xlsx::new(reader()).map(Sheets::Xlsx).map_err(broken);
    }
    if bytes.starts_with(OLE_MAGIC) {
        // 암호를 건 xlsx는 속이 xls와 같은 상자에 들어 있다
        if matches!(Xlsx::new(reader()), Err(XlsxError::Password)) {
            return Err(locked());
        }
        return Xls::new(reader()).map(Sheets::Xls).map_err(|e| match e {
            XlsError::Password => locked(),
            e => broken(e),
        });
    }
    // 웹 시스템이 HTML이나 CSV를 .xls 이름으로 내려 주는 일이 많다
    Err("엑셀 형식이 아닌 파일입니다. 엑셀에서 열어 xlsx로 다시 저장한 뒤 골라 주세요.".into())
}

fn locked() -> String {
    "암호가 걸린 파일입니다. 엑셀에서 암호를 풀고 다시 저장해 주세요.".into()
}

fn broken(e: impl std::fmt::Display) -> String {
    format!("엑셀 파일을 열지 못했습니다. 엑셀에서 열어 xlsx로 다시 저장해 보세요. ({e})")
}

/// 차트 시트는 빼고, 숨긴 시트는 보이는 시트가 없을 때만 보여 준다
fn sheet_names(book: &Book) -> Vec<String> {
    let names = |hidden_too: bool| -> Vec<String> {
        book.sheets_metadata()
            .iter()
            .filter(|s| s.typ == SheetType::WorkSheet)
            .filter(|s| hidden_too || s.visible == SheetVisible::Visible)
            .map(|s| s.name.clone())
            .collect()
    };
    let visible = names(false);
    if visible.is_empty() {
        names(true)
    } else {
        visible
    }
}

fn records<'a>(
    range: &'a Range<Data>,
    styles: Option<&'a StyleRange>,
    skip_rows: usize,
    notes: &'a mut Notes,
) -> impl Iterator<Item = Result<Vec<String>, String>> + 'a {
    // 표는 값이 있는 첫 칸부터라, 엑셀에 보이는 행 번호로 되돌려 건너뛴다
    let (first_row, first_column) = range.start().unwrap_or_default();
    (first_row..)
        .zip(range.rows())
        .skip_while(move |(row, _)| (*row as usize) < skip_rows)
        .map(move |(row, cells)| {
            Ok((first_column..)
                .zip(cells)
                .map(|(column, cell)| {
                    let format = styles.map(|styles| {
                        styles
                            .get((row, column))
                            .and_then(|style| style.number_format.as_ref())
                            .map_or("General", |format| format.format_code.as_str())
                    });
                    cell_text(cell, format, notes)
                })
                .collect())
        })
}

/// 읽으면서 만난, 사용자가 알아야 할 일
#[derive(Default)]
struct Notes {
    unknown_format: bool,
    raw_number: bool,
    error_cell: bool,
}

impl Notes {
    fn warnings(&self) -> Vec<String> {
        [
            (self.unknown_format, LEADING_ZERO),
            (self.raw_number, RAW_NUMBER),
            (self.error_cell, ERROR_CELL),
        ]
        .into_iter()
        .filter(|(on, _)| *on)
        .map(|(_, text)| text.to_owned())
        .collect()
    }
}

/// `format`이 없으면 서식을 읽을 수 없는 파일이다
fn cell_text(cell: &Data, format: Option<&str>, notes: &mut Notes) -> String {
    match cell {
        Data::Empty => String::new(),
        Data::String(text) => normalize_newlines(text),
        Data::Int(n) => number_text(*n as f64, format, notes),
        Data::Float(n) => number_text(*n, format, notes),
        Data::Bool(value) => if *value { "TRUE" } else { "FALSE" }.into(),
        Data::DateTime(value) => date_text(value),
        Data::DateTimeIso(text) => iso_date_text(text),
        Data::DurationIso(text) => iso_duration_text(text).unwrap_or_else(|| text.clone()),
        Data::Error(error) => {
            notes.error_cell = true;
            error.to_string()
        }
    }
}

fn number_text(n: f64, format: Option<&str>, notes: &mut Notes) -> String {
    let plain = plain_number(n);
    let Some(format) = format else {
        notes.unknown_format = true;
        return plain;
    };
    // 천 단위 쉼표만 다른 서식은 숫자 그대로 쓴다
    if matches!(format, "General" | "@" | "#,##0" | "#" | "0") {
        return plain;
    }
    zero_filled(&plain, format).unwrap_or_else(|| {
        notes.raw_number = true;
        plain
    })
}

/// 엑셀처럼 유효숫자 15자리까지만 쓴다 (0.1+0.2가 0.30000000000000004로 나오지 않게)
fn plain_number(n: f64) -> String {
    let rounded = format!("{n:.14e}").parse().unwrap_or(n);
    // -0을 0으로
    format!("{}", rounded + 0.0)
}

/// `00000`, `000-0000`, `"A-"0000`, `0.00`처럼 0과 고정 글자로만 된 서식을 적용한다.
/// 모르는 기호가 있거나 자리가 모자라 값이 바뀌면 없음
fn zero_filled(plain: &str, format: &str) -> Option<String> {
    enum Part {
        Digit,
        Point,
        Literal(char),
    }
    let mut parts = Vec::new();
    let mut chars = format.chars();
    while let Some(c) = chars.next() {
        match c {
            '0' => parts.push(Part::Digit),
            '.' => parts.push(Part::Point),
            '-' | ' ' | '(' | ')' => parts.push(Part::Literal(c)),
            '\\' => parts.push(Part::Literal(chars.next()?)),
            '"' => loop {
                match chars.next()? {
                    '"' => break,
                    c => parts.push(Part::Literal(c)),
                }
            },
            _ => return None,
        }
    }
    let point = parts.iter().position(|p| matches!(p, Part::Point));
    let (whole_parts, decimal_parts) = match point {
        Some(i) => (&parts[..i], &parts[i + 1..]),
        None => (&parts[..], &parts[..0]),
    };
    let digits = |parts: &[Part]| parts.iter().filter(|p| matches!(p, Part::Digit)).count();

    let (whole, decimal) = plain.split_once('.').unwrap_or((plain, ""));
    let room = digits(whole_parts);
    if room == 0 || whole.starts_with('-') || decimal.len() > digits(decimal_parts) {
        return None;
    }

    let padded = format!("{whole:0>room$}");
    // 자리보다 긴 숫자는 엑셀처럼 첫 자리에 몰아넣는다
    let (extra, rest) = padded.split_at(padded.len() - room);
    let mut rest = rest.chars();
    let mut out = String::new();
    let mut first = true;
    for part in whole_parts {
        match part {
            Part::Digit => {
                if std::mem::take(&mut first) {
                    out.push_str(extra);
                }
                out.extend(rest.next());
            }
            Part::Literal(c) => out.push(*c),
            Part::Point => return None,
        }
    }
    if point.is_some() {
        out.push('.');
    }
    let mut decimal = decimal.chars();
    for part in decimal_parts {
        match part {
            Part::Digit => out.push(decimal.next().unwrap_or('0')),
            Part::Literal(c) => out.push(*c),
            Part::Point => return None,
        }
    }
    Some(out)
}

fn date_text(value: &ExcelDateTime) -> String {
    if value.is_duration() {
        let minutes = (value.as_f64() * 24.0 * 60.0).round() as i64;
        let sign = if minutes < 0 { "-" } else { "" };
        let minutes = minutes.abs();
        return format!("{sign}{}:{:02}", minutes / 60, minutes % 60);
    }
    let (year, month, day, hour, minute, ..) = value.to_ymd_hms_milli();
    // 날짜 없이 시각만 적은 칸
    if (0.0..1.0).contains(&value.as_f64()) {
        return format!("{hour:02}:{minute:02}");
    }
    let date = format!("{year:04}-{month:02}-{day:02}");
    if (hour, minute) == (0, 0) {
        date
    } else {
        format!("{date} {hour:02}:{minute:02}")
    }
}

/// ods의 날짜 `2026-12-31T09:30:00`
fn iso_date_text(text: &str) -> String {
    let (date, time) = text.split_once('T').unwrap_or((text, ""));
    match time.get(..5) {
        None | Some("00:00") => date.to_owned(),
        Some(time) => format!("{date} {time}"),
    }
}

/// ods의 시각 `PT09H30M00S`
fn iso_duration_text(text: &str) -> Option<String> {
    let (hours, rest) = text.strip_prefix("PT")?.split_once('H')?;
    let (minutes, _) = rest.split_once('M')?;
    Some(format!(
        "{:02}:{:02}",
        hours.parse::<u32>().ok()?,
        minutes.parse::<u32>().ok()?
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_xlsxwriter::{Format, Formula, Workbook};

    fn auto(bytes: &[u8]) -> TableRead {
        read(bytes, "xlsx", &TableReadOptions::default()).unwrap()
    }

    /// 한 열에 (값, 서식)을 차례로 적은 파일
    fn numbers(cells: &[(f64, &str)]) -> Vec<u8> {
        let mut book = Workbook::new();
        let sheet = book.add_worksheet();
        sheet.write(0, 0, "값").unwrap();
        for (row, (value, format)) in (1..).zip(cells) {
            let format = Format::new().set_num_format(*format);
            sheet
                .write_number_with_format(row, 0, *value, &format)
                .unwrap();
        }
        book.save_to_buffer().unwrap()
    }

    fn column(table: &TableRead) -> Vec<&str> {
        table.rows.iter().map(|row| row[0].as_str()).collect()
    }

    #[test]
    fn writes_numbers_as_shown() {
        let table = auto(&numbers(&[
            (123.0, "General"),
            (12.5, "General"),
            (0.1 + 0.2, "General"),
            (8_801_234_567_893.0, "0"),
            (12000.0, "#,##0"),
            (-3.0, "General"),
            (123.0, "00000"),
            (123456.0, "00000"),
            (1_234_567.0, "000-0000"),
            (7.0, "\"A-\"0000"),
            (1.5, "0.00"),
        ]));
        assert_eq!(
            column(&table),
            [
                "123",
                "12.5",
                "0.3",
                "8801234567893",
                "12000",
                "-3",
                "00123",
                "123456",
                "123-4567",
                "A-0007",
                "1.50"
            ]
        );
        assert!(table.warnings.is_empty(), "{:?}", table.warnings);
    }

    #[test]
    fn warns_when_number_format_cannot_be_kept() {
        for (value, format, text) in [
            (0.1, "0%", "0.1"),
            (1.25, "0.0", "1.25"),
            (5.0, "[<10]000;0", "5"),
        ] {
            let table = auto(&numbers(&[(value, format)]));
            assert_eq!(column(&table), [text], "{format}");
            assert_eq!(table.warnings, [RAW_NUMBER], "{format}");
        }
        // 서식을 못 읽는 xls·ods
        let mut notes = Notes::default();
        assert_eq!(cell_text(&Data::Float(123.0), None, &mut notes), "123");
        assert_eq!(notes.warnings(), [LEADING_ZERO]);
    }

    #[test]
    fn writes_dates_without_empty_time() {
        let day = 46387.0; // 2026-12-31
        let mut cells = vec![
            (day, "yyyy-mm-dd"),
            (day + 9.5 / 24.0, "yyyy-mm-dd hh:mm"),
            (0.5, "hh:mm"),
            (1.5, "[h]:mm"),
        ];
        let expected = ["2026-12-31", "2026-12-31 09:30", "12:00", "36:00"];
        assert_eq!(column(&auto(&numbers(&cells))), expected);

        // 실수 오차로 1분 앞 시각이 나오지 않는지 하루치를 모두 본다
        cells = (1..1440)
            .map(|m| (day + f64::from(m) / 1440.0, "yyyy-mm-dd hh:mm"))
            .collect();
        for (minute, text) in (1..).zip(column(&auto(&numbers(&cells)))) {
            let time = format!("2026-12-31 {:02}:{:02}", minute / 60, minute % 60);
            assert_eq!(text, time);
        }
    }

    #[test]
    fn writes_iso_dates_from_ods() {
        assert_eq!(iso_date_text("2026-12-31"), "2026-12-31");
        assert_eq!(iso_date_text("2026-12-31T00:00:00"), "2026-12-31");
        assert_eq!(iso_date_text("2026-12-31T09:30:00"), "2026-12-31 09:30");
        assert_eq!(iso_duration_text("PT09H30M00S").unwrap(), "09:30");
        assert_eq!(iso_duration_text("P1D"), None);
    }

    #[test]
    fn reads_sheets_text_and_errors() {
        let mut book = Workbook::new();
        book.add_worksheet()
            .set_name("숨김")
            .unwrap()
            .set_hidden(true);
        let first = book.add_worksheet().set_name("제품").unwrap();
        first.set_active(true);
        // 왼쪽 위가 비어 있고 제목이 붙은 표
        first.write(1, 1, "12월 목록").unwrap();
        for (column, name) in (1..).zip(["코드", "확인", "비고"]) {
            first.write(3, column, name).unwrap();
        }
        first.write(4, 1, "00123").unwrap();
        first.write(4, 2, true).unwrap();
        first.write(4, 3, "가\n나").unwrap();
        first.write(6, 1, "00124").unwrap();
        first
            .write_formula(6, 2, Formula::new("=NA()").set_result("#N/A"))
            .unwrap();
        book.add_worksheet()
            .set_name("둘째")
            .unwrap()
            .write(0, 0, "x")
            .unwrap();
        let bytes = book.save_to_buffer().unwrap();

        let options = |sheet: Option<&str>, skip| TableReadOptions {
            sheet: sheet.map(str::to_owned),
            skip_rows: Some(skip),
            ..Default::default()
        };
        // 엑셀 화면의 행 번호로 3줄(빈 줄, 제목, 빈 줄)을 건너뛴다
        let table = read(&bytes, "xlsx", &options(None, 3)).unwrap();
        assert_eq!(table.sheets, ["제품", "둘째"]);
        assert_eq!(table.sheet.as_deref(), Some("제품"));
        assert_eq!(table.columns, ["코드", "확인", "비고"]);
        assert_eq!(
            table.rows,
            [["00123", "TRUE", "가\n나"], ["00124", "#N/A", ""]]
        );
        assert_eq!(table.warnings, [ERROR_CELL]);

        let second = read(&bytes, "xlsx", &options(Some("둘째"), 0)).unwrap();
        assert_eq!(second.columns, ["x"]);
        let error = read(&bytes, "xlsx", &options(Some("없음"), 0)).unwrap_err();
        assert!(error.contains("시트를 찾지"), "{error}");
        // 속이 xlsx인데 이름만 xls인 파일
        assert!(read(&bytes, "xls", &options(None, 3)).is_ok());
    }

    #[test]
    fn explains_files_it_cannot_open() {
        let error = |bytes: &[u8]| read(bytes, "xls", &TableReadOptions::default()).unwrap_err();
        assert!(error(b"<html><table>").contains("엑셀 형식이 아닌"));
        assert!(error(b"PK\x03\x04broken").contains("열지 못했습니다"));
        assert!(error(&[OLE_MAGIC, &[0; 600]].concat()).contains("열지 못했습니다"));
    }
}

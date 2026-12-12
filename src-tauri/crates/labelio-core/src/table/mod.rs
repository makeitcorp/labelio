//! CSV와 엑셀 파일을 글자로만 된 표로 읽는다. 모양은 `src/ipc/commands.ts`의 `TableRead`와 같다.

mod excel;
mod text;

use std::{collections::HashSet, path::Path};

use serde::{Deserialize, Serialize};

use text::{Delimiter, TextEncoding};

const TEXT_EXTENSIONS: [&str; 3] = ["csv", "tsv", "txt"];
const EXCEL_EXTENSIONS: [&str; 4] = ["xlsx", "xls", "xlsm", "ods"];
pub const MAX_FILE_BYTES: usize = 50 * 1024 * 1024;
const MAX_ROWS: usize = 5_000;
/// 행마다 열 수만큼 칸을 채우므로, 칸이 이상하게 많은 파일이 메모리를 다 쓰지 않게 막는다
const MAX_COLUMNS: usize = 500;

/// 파일 선택창에 보여 줄 확장자
pub fn extensions() -> Vec<&'static str> {
    [&TEXT_EXTENSIONS[..], &EXCEL_EXTENSIONS[..]].concat()
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct TableReadOptions {
    sheet: Option<String>,
    encoding: Option<TextEncoding>,
    delimiter: Option<Delimiter>,
    header_row: Option<bool>,
    skip_rows: Option<usize>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
enum TableKind {
    Csv,
    Excel,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TableRead {
    pub file_name: String,
    kind: TableKind,
    sheets: Vec<String>,
    sheet: Option<String>,
    encoding: Option<TextEncoding>,
    delimiter: Option<Delimiter>,
    header_row: bool,
    skip_rows: usize,
    columns: Vec<String>,
    rows: Vec<Vec<String>>,
    total_rows: usize,
    truncated: bool,
    warnings: Vec<String>,
}

pub fn read(
    bytes: &[u8],
    file_name: &str,
    options: &TableReadOptions,
) -> Result<TableRead, String> {
    let extension = check_extension(file_name)?;
    if bytes.len() > MAX_FILE_BYTES {
        return Err(format!(
            "파일이 너무 큽니다. {}MB까지 읽을 수 있습니다.",
            MAX_FILE_BYTES / 1024 / 1024
        ));
    }
    let mut table = if EXCEL_EXTENSIONS.contains(&extension.as_str()) {
        excel::read(bytes, &extension, options)?
    } else {
        text::read(bytes, &extension, options)?
    };
    table.file_name = file_name.to_owned();
    Ok(table)
}

/// 소문자로 바꾼 확장자. 앱은 파일을 읽기 전에도 부른다
pub fn check_extension(file_name: &str) -> Result<String, String> {
    let extension = Path::new(file_name)
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_lowercase();
    if extensions().contains(&extension.as_str()) {
        Ok(extension)
    } else {
        Err(format!(
            "읽을 수 없는 파일 형식입니다. {} 파일을 골라 주세요.",
            extensions().join(", ")
        ))
    }
}

/// 열 이름과 행을 정리한 결과
struct Shaped {
    columns: Vec<String>,
    rows: Vec<Vec<String>>,
    total_rows: usize,
}

impl Shaped {
    fn truncated(&self) -> bool {
        self.rows.len() < self.total_rows
    }
}

/// 빈 행을 버리고, 열 이름을 정하고, 모든 행의 칸 수를 맞춘다.
/// 넘치는 행은 세기만 한다
fn shape(
    records: impl IntoIterator<Item = Result<Vec<String>, String>>,
    header_row: bool,
    max_rows: usize,
) -> Result<Shaped, String> {
    let mut header: Option<Vec<String>> = None;
    let mut rows: Vec<Vec<String>> = Vec::new();
    let mut total_rows = 0;
    let mut width = 0;
    for record in records {
        let record = record?;
        if record.iter().all(|cell| cell.trim().is_empty()) {
            continue;
        }
        let is_header = header_row && header.is_none();
        if !is_header {
            total_rows += 1;
            if rows.len() == max_rows {
                continue;
            }
        }
        width = width.max(record.len());
        if width > MAX_COLUMNS {
            return Err(format!(
                "열이 너무 많습니다. {MAX_COLUMNS}개까지 읽을 수 있습니다. 구분자가 맞는지 확인해 주세요."
            ));
        }
        if is_header {
            header = Some(record);
        } else {
            rows.push(record);
        }
    }
    if width == 0 {
        return Err("읽을 내용이 없습니다. 파일이나 건너뛸 줄 수를 확인해 주세요.".into());
    }
    for row in &mut rows {
        row.resize(width, String::new());
    }
    Ok(Shaped {
        columns: column_names(header.unwrap_or_default(), width),
        rows,
        total_rows,
    })
}

/// 열 이름은 변수와 잇는 열쇠라 비거나 겹치면 안 된다
fn column_names(header: Vec<String>, width: usize) -> Vec<String> {
    // 이름에 든 줄바꿈은 화면에서 안 보여 같은 이름처럼 보인다
    let mut names: Vec<String> = header
        .iter()
        .map(|name| name.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect();
    names.resize(width, String::new());

    // 원래 있던 "이름 (2)"를 새로 붙인 번호가 빼앗지 않게, 처음부터 있던 이름을 먼저 잡아 둔다
    let original: HashSet<String> = names.iter().cloned().collect();
    let mut used = HashSet::new();
    for (i, name) in names.iter_mut().enumerate() {
        let base = if name.is_empty() {
            format!("열 {}", i + 1)
        } else {
            name.clone()
        };
        let free = |candidate: &String, used: &HashSet<String>| {
            !used.contains(candidate) && (candidate == name || !original.contains(candidate))
        };
        let unique = std::iter::once(base.clone())
            .chain((2..).map(|n| format!("{base} ({n})")))
            .find(|candidate| free(candidate, &used))
            .unwrap_or(base);
        used.insert(unique.clone());
        *name = unique;
    }
    names
}

/// 운영체제마다 다른 줄바꿈을 화면이 쓰는 `\n`으로 맞춘다
fn normalize_newlines(cell: &str) -> String {
    cell.replace("\r\n", "\n").replace('\r', "\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn records(rows: &[&[&str]]) -> Vec<Result<Vec<String>, String>> {
        rows.iter()
            .map(|row| Ok(row.iter().map(|c| c.to_string()).collect()))
            .collect()
    }

    #[test]
    fn names_blank_and_duplicate_columns() {
        let names = |header: &[&str], width| {
            column_names(header.iter().map(|s| s.to_string()).collect(), width)
        };
        assert_eq!(
            names(&["이름", "", "이름", " 이름 "], 5),
            ["이름", "열 2", "이름 (2)", "이름 (3)", "열 5"]
        );
        // 파일에 이미 있던 이름은 그대로 남는다
        assert_eq!(
            names(&["이름", "이름", "이름 (2)"], 3),
            ["이름", "이름 (3)", "이름 (2)"]
        );
        assert_eq!(names(&["", "열 1"], 2), ["열 1 (2)", "열 1"]);
        assert_eq!(names(&["제조\n일자"], 1), ["제조 일자"]);
    }

    #[test]
    fn evens_out_rows_and_drops_blank_ones() {
        let table = shape(
            records(&[&["a", "b"], &["1"], &["", " "], &["2", "3", "4"]]),
            true,
            10,
        )
        .unwrap();
        assert_eq!(table.columns, ["a", "b", "열 3"]);
        assert_eq!(table.rows, [["1", "", ""], ["2", "3", "4"]]);
        assert_eq!(table.total_rows, 2);
        assert!(!table.truncated());
    }

    #[test]
    fn counts_rows_past_the_limit() {
        let table = shape(records(&[&["a"], &["1"], &["2"], &["3"], &[""]]), true, 2).unwrap();
        assert_eq!(table.rows, [["1"], ["2"]]);
        assert_eq!(table.total_rows, 3);
        assert!(table.truncated());
    }

    #[test]
    fn rejects_empty_and_too_wide_tables() {
        assert!(shape(records(&[&[""]]), true, 10).is_err());
        let wide = vec!["x"; MAX_COLUMNS + 1];
        assert!(shape(records(&[&wide]), false, 10).is_err());
        // 머리글만 있는 파일은 열 연결을 미리 해 볼 수 있게 연다
        let table = shape(records(&[&["a"]]), true, 10).unwrap();
        assert!(table.rows.is_empty());
    }

    #[test]
    fn matches_frontend_contract() {
        let options: TableReadOptions = serde_json::from_value(serde_json::json!({
            "encoding": "euc-kr", "delimiter": ";", "headerRow": true, "skipRows": 0
        }))
        .unwrap();
        let json = serde_json::to_value(read(b"a;b\n1;2\n", "a.CSV", &options).unwrap()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "fileName": "a.CSV", "kind": "csv", "sheets": [], "sheet": null,
                "encoding": "euc-kr", "delimiter": ";", "headerRow": true, "skipRows": 0,
                "columns": ["a", "b"], "rows": [["1", "2"]], "totalRows": 1,
                "truncated": false, "warnings": []
            })
        );
        for name in ["utf-8", "euc-kr", "utf-16le", "utf-16be"] {
            let encoding: TextEncoding = serde_json::from_value(name.into()).unwrap();
            assert_eq!(serde_json::to_value(encoding).unwrap(), name);
        }
        for name in [",", "\t", ";", "|"] {
            let delimiter: Delimiter = serde_json::from_value(name.into()).unwrap();
            assert_eq!(serde_json::to_value(delimiter).unwrap(), name);
        }
    }

    #[test]
    fn rejects_unknown_types_and_large_files() {
        let options = TableReadOptions::default();
        let error = read(b"x", "a.pdf", &options).unwrap_err();
        assert!(error.contains("파일 형식"), "{error}");
        let error = read(&vec![b'x'; MAX_FILE_BYTES + 1], "a.csv", &options).unwrap_err();
        assert!(error.contains("너무 큽니다"), "{error}");
    }
}

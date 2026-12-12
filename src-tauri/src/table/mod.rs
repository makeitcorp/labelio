//! CSV와 엑셀 파일을 글자로만 된 표로 읽는다. 모양은 `src/ipc/commands.ts`의 `TableRead`와 같다.

mod excel;
mod text;

use std::{
    collections::HashSet,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
};

use serde::{Deserialize, Serialize};

use text::{Delimiter, TextEncoding};

const TEXT_EXTENSIONS: [&str; 3] = ["csv", "tsv", "txt"];
const EXCEL_EXTENSIONS: [&str; 4] = ["xlsx", "xls", "xlsm", "ods"];
const MAX_FILE_BYTES: u64 = 50 * 1024 * 1024;
const MAX_ROWS: usize = 5_000;
/// 행마다 열 수만큼 칸을 채우므로, 칸이 이상하게 많은 파일이 메모리를 다 쓰지 않게 막는다
const MAX_COLUMNS: usize = 500;

/// 파일 선택창에 보여 줄 확장자
pub fn extensions() -> Vec<&'static str> {
    [&TEXT_EXTENSIONS[..], &EXCEL_EXTENSIONS[..]].concat()
}

/// 사용자가 파일 선택창에서 고른 경로. 화면이 아무 경로나 읽게 하지 못하게 한다
#[derive(Default)]
pub struct PickedPaths(Mutex<HashSet<PathBuf>>);

impl PickedPaths {
    pub fn allow(&self, path: PathBuf) {
        self.paths().insert(path);
    }

    fn check(&self, path: &Path) -> Result<(), String> {
        if self.paths().contains(path) {
            Ok(())
        } else {
            Err("파일 열기로 고른 파일만 읽을 수 있습니다. 파일을 다시 골라 주세요.".into())
        }
    }

    fn paths(&self) -> std::sync::MutexGuard<'_, HashSet<PathBuf>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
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
    path: String,
    file_name: String,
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
    picked: &PickedPaths,
    path: &str,
    options: &TableReadOptions,
) -> Result<TableRead, String> {
    let file = Path::new(path);
    picked.check(file)?;
    let extension = file
        .extension()
        .and_then(|e| e.to_str())
        .unwrap_or_default()
        .to_lowercase();
    let is_excel = EXCEL_EXTENSIONS.contains(&extension.as_str());
    if !is_excel && !TEXT_EXTENSIONS.contains(&extension.as_str()) {
        return Err(format!(
            "읽을 수 없는 파일 형식입니다. {} 파일을 골라 주세요.",
            extensions().join(", ")
        ));
    }

    let bytes = read_file(file, MAX_FILE_BYTES)?;
    let mut table = if is_excel {
        excel::read(&bytes, &extension, options)?
    } else {
        text::read(&bytes, &extension, options)?
    };
    table.path = path.to_owned();
    table.file_name = file
        .file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned();
    Ok(table)
}

fn read_file(path: &Path, limit: u64) -> Result<Vec<u8>, String> {
    let fail = |e: std::io::Error| {
        format!("파일을 읽지 못했습니다. 다른 프로그램에서 열려 있으면 닫고 다시 해 주세요. ({e})")
    };
    let mut bytes = Vec::new();
    // 읽는 동안 파일이 커질 수 있어 크기 정보 대신 실제로 읽은 양을 본다
    File::open(path)
        .map_err(fail)?
        .take(limit + 1)
        .read_to_end(&mut bytes)
        .map_err(fail)?;
    if bytes.len() as u64 > limit {
        return Err(format!(
            "파일이 너무 큽니다. {}MB까지 읽을 수 있습니다.",
            limit / 1024 / 1024
        ));
    }
    Ok(bytes)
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

    fn pick(dir: &tempfile::TempDir, name: &str, content: &[u8]) -> (PickedPaths, String) {
        let path = dir.path().join(name);
        std::fs::write(&path, content).unwrap();
        let picked = PickedPaths::default();
        picked.allow(path.clone());
        (picked, path.to_str().unwrap().to_owned())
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
    fn reads_only_picked_paths() {
        let dir = tempfile::tempdir().unwrap();
        let (picked, path) = pick(&dir, "표.csv", "이름\n가\n".as_bytes());
        let options = TableReadOptions::default();

        let table = read(&picked, &path, &options).unwrap();
        assert_eq!((table.file_name.as_str(), &table.path), ("표.csv", &path));

        let other = dir.path().join("다른.csv");
        std::fs::write(&other, "비밀\n1\n").unwrap();
        let error = read(&picked, other.to_str().unwrap(), &options).unwrap_err();
        assert!(error.contains("고른 파일만"), "{error}");
        let sneaky = format!("{}/../다른.csv", dir.path().display());
        assert!(read(&picked, &sneaky, &options).is_err());
    }

    #[test]
    fn rejects_unknown_types_and_large_files() {
        let dir = tempfile::tempdir().unwrap();
        let (picked, path) = pick(&dir, "a.pdf", b"x");
        let error = read(&picked, &path, &TableReadOptions::default()).unwrap_err();
        assert!(error.contains("파일 형식"), "{error}");

        let path = Path::new(&path);
        assert!(read_file(path, 1).is_ok());
        assert!(read_file(path, 0).unwrap_err().contains("너무 큽니다"));
        assert!(read_file(&dir.path().join("없음.csv"), 1).is_err());
    }

    #[test]
    fn matches_frontend_contract() {
        let dir = tempfile::tempdir().unwrap();
        let (picked, path) = pick(&dir, "a.CSV", b"a;b\n1;2\n");
        let options: TableReadOptions = serde_json::from_value(serde_json::json!({
            "encoding": "euc-kr", "delimiter": ";", "headerRow": true, "skipRows": 0
        }))
        .unwrap();
        let json = serde_json::to_value(read(&picked, &path, &options).unwrap()).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "path": path, "fileName": "a.CSV", "kind": "csv", "sheets": [], "sheet": null,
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
}

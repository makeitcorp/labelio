//! 사용자가 고른 표 파일을 디스크에서 읽는다. 내용을 푸는 일은 `labelio-core`가 한다.

use std::{fs::File, io::Read, path::Path};

use labelio_core::table::{self, MAX_FILE_BYTES, TableRead, TableReadOptions, check_extension};
use serde::Serialize;

use crate::picked::PickedPaths;

#[derive(Debug, Serialize)]
pub struct TableFile {
    path: String,
    #[serde(flatten)]
    table: TableRead,
}

pub fn read(
    picked: &PickedPaths,
    path: &str,
    options: &TableReadOptions,
) -> Result<TableFile, String> {
    let file = Path::new(path);
    if !picked.contains(file) {
        return Err("파일 열기로 고른 파일만 읽을 수 있습니다. 파일을 다시 골라 주세요.".into());
    }
    let name = file.file_name().unwrap_or_default().to_string_lossy();
    check_extension(&name)?;
    Ok(TableFile {
        path: path.to_owned(),
        table: table::read(&read_file(file)?, &name, options)?,
    })
}

/// 너무 큰 파일은 한도보다 한 바이트만 더 읽는다. 크기 검사는 core가 한다
fn read_file(path: &Path) -> Result<Vec<u8>, String> {
    let fail = |e: std::io::Error| {
        format!("파일을 읽지 못했습니다. 다른 프로그램에서 열려 있으면 닫고 다시 해 주세요. ({e})")
    };
    let mut bytes = Vec::new();
    File::open(path)
        .map_err(fail)?
        .take(MAX_FILE_BYTES as u64 + 1)
        .read_to_end(&mut bytes)
        .map_err(fail)?;
    Ok(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pick(dir: &tempfile::TempDir, name: &str, content: &[u8]) -> (PickedPaths, String) {
        let path = dir.path().join(name);
        std::fs::write(&path, content).unwrap();
        let picked = PickedPaths::default();
        picked.allow(path.clone());
        (picked, path.to_str().unwrap().to_owned())
    }

    #[test]
    fn reads_only_picked_paths() {
        let dir = tempfile::tempdir().unwrap();
        let (picked, path) = pick(&dir, "표.csv", "이름\n가\n".as_bytes());
        let options = TableReadOptions::default();

        let json = serde_json::to_value(read(&picked, &path, &options).unwrap()).unwrap();
        assert_eq!(json["path"], path);
        assert_eq!(json["fileName"], "표.csv");
        assert_eq!(json["rows"], serde_json::json!([["가"]]));

        let other = dir.path().join("다른.csv");
        std::fs::write(&other, "비밀\n1\n").unwrap();
        let error = read(&picked, other.to_str().unwrap(), &options).unwrap_err();
        assert!(error.contains("고른 파일만"), "{error}");
        let sneaky = format!("{}/../다른.csv", dir.path().display());
        assert!(read(&picked, &sneaky, &options).is_err());
    }

    #[test]
    fn explains_unreadable_files() {
        let dir = tempfile::tempdir().unwrap();
        let (picked, path) = pick(&dir, "a.csv", b"x");
        std::fs::remove_file(&path).unwrap();
        let error = read(&picked, &path, &TableReadOptions::default()).unwrap_err();
        assert!(error.contains("읽지 못했습니다"), "{error}");
    }
}

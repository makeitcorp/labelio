//! 사용자가 파일 창에서 고른 경로. 화면이 아무 경로나 읽고 쓰게 하지 못하게 한다

use std::{
    collections::HashSet,
    path::{Path, PathBuf},
    sync::{Mutex, PoisonError},
};

/// 읽으려고 고른 파일을 덮어쓸 수 없게 따로 둔다
#[derive(Default)]
pub struct PickedFiles {
    /// 읽을 표 파일
    pub tables: PickedPaths,
    /// 프린터 명령을 쓸 파일
    pub outputs: PickedPaths,
}

#[derive(Default)]
pub struct PickedPaths(Mutex<HashSet<PathBuf>>);

impl PickedPaths {
    pub fn allow(&self, path: PathBuf) {
        self.paths().insert(path);
    }

    pub fn contains(&self, path: &Path) -> bool {
        self.paths().contains(path)
    }

    fn paths(&self) -> std::sync::MutexGuard<'_, HashSet<PathBuf>> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }
}

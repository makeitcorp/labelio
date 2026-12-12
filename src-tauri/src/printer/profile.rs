//! 프린터 프로필 저장 (앱 설정 폴더의 printers.json)

use std::{
    fs,
    io::{ErrorKind, Write},
    path::PathBuf,
    sync::{Mutex, MutexGuard, PoisonError},
};

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum DriverKind {
    ZplTcp,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterProfile {
    pub id: String,
    pub name: String,
    pub driver: DriverKind,
    pub host: String,
    pub port: u16,
    pub dpi: u32,
}

impl PrinterProfile {
    fn normalized(mut self) -> Result<Self, String> {
        self.name = self.name.trim().to_owned();
        self.host = self.host.trim().to_owned();
        if self.name.is_empty() {
            return Err("프린터 이름을 입력해 주세요.".into());
        }
        if self.host.is_empty() {
            return Err("프린터 주소를 입력해 주세요.".into());
        }
        if self.port == 0 {
            return Err("포트는 1~65535 사이로 입력해 주세요.".into());
        }
        if self.dpi == 0 {
            return Err("해상도(dpi)는 1 이상으로 입력해 주세요.".into());
        }
        Ok(self)
    }
}

pub struct ProfileStore {
    path: PathBuf,
    /// 읽고 고쳐 쓰는 동안 다른 저장이 끼어들지 않게 한다
    lock: Mutex<()>,
}

impl ProfileStore {
    pub fn new(path: PathBuf) -> Self {
        Self {
            path,
            lock: Mutex::new(()),
        }
    }

    pub fn list(&self) -> Result<Vec<PrinterProfile>, String> {
        let _guard = self.guard();
        self.read()
    }

    pub fn get(&self, id: &str) -> Result<PrinterProfile, String> {
        self.list()?
            .into_iter()
            .find(|p| p.id == id)
            .ok_or_else(not_found)
    }

    pub fn save(&self, profile: PrinterProfile) -> Result<PrinterProfile, String> {
        let mut profile = profile.normalized()?;
        let _guard = self.guard();
        let mut profiles = self.read()?;
        if profile.id.is_empty() {
            profile.id = uuid::Uuid::new_v4().to_string();
            profiles.push(profile.clone());
        } else {
            let slot = profiles
                .iter_mut()
                .find(|p| p.id == profile.id)
                .ok_or_else(not_found)?;
            *slot = profile.clone();
        }
        self.write(&profiles)?;
        Ok(profile)
    }

    /// 이미 없는 프린터를 지우는 것은 성공으로 본다
    pub fn delete(&self, id: &str) -> Result<(), String> {
        let _guard = self.guard();
        let mut profiles = self.read()?;
        let before = profiles.len();
        profiles.retain(|p| p.id != id);
        if profiles.len() == before {
            return Ok(());
        }
        self.write(&profiles)
    }

    fn guard(&self) -> MutexGuard<'_, ()> {
        self.lock.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// 깨진 파일을 빈 목록으로 보면 다음 저장이 덮어써 버리므로 오류로 돌려준다
    fn read(&self) -> Result<Vec<PrinterProfile>, String> {
        let text = match fs::read_to_string(&self.path) {
            Ok(text) => text,
            Err(e) if e.kind() == ErrorKind::NotFound => return Ok(Vec::new()),
            Err(e) => return Err(format!("프린터 목록을 읽지 못했습니다: {e}")),
        };
        serde_json::from_str(&text).map_err(|e| {
            format!(
                "프린터 목록 파일이 깨졌습니다 ({}): {e}",
                self.path.display()
            )
        })
    }

    fn write(&self, profiles: &[PrinterProfile]) -> Result<(), String> {
        self.try_write(profiles)
            .map_err(|e| format!("프린터 목록을 저장하지 못했습니다: {e}"))
    }

    fn try_write(&self, profiles: &[PrinterProfile]) -> std::io::Result<()> {
        let dir = self.path.parent().ok_or(ErrorKind::InvalidInput)?;
        fs::create_dir_all(dir)?;
        // rename이 한 번에 되려면 임시 파일이 같은 폴더에 있어야 한다
        let mut file = tempfile::NamedTempFile::new_in(dir)?;
        serde_json::to_writer_pretty(&mut file, profiles)?;
        file.flush()?;
        file.as_file().sync_all()?;
        file.persist(&self.path)?;
        Ok(())
    }
}

fn not_found() -> String {
    "등록된 프린터를 찾을 수 없습니다. 목록에서 다시 선택해 주세요.".into()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sample(name: &str) -> PrinterProfile {
        PrinterProfile {
            id: String::new(),
            name: name.into(),
            driver: DriverKind::ZplTcp,
            host: " 192.0.2.10 ".into(),
            port: 9100,
            dpi: 203,
        }
    }

    fn store() -> (tempfile::TempDir, ProfileStore) {
        let dir = tempfile::tempdir().unwrap();
        let store = ProfileStore::new(dir.path().join("config/printers.json"));
        (dir, store)
    }

    #[test]
    fn create_update_delete_survive_reopen() {
        let (_dir, store) = store();
        assert_eq!(store.list().unwrap(), []);

        let first = store.save(sample("하나")).unwrap();
        let second = store.save(sample("둘")).unwrap();
        assert!(!first.id.is_empty());
        assert_ne!(first.id, second.id);
        assert_eq!(first.host, "192.0.2.10");

        let renamed = PrinterProfile {
            name: "새 이름".into(),
            ..first.clone()
        };
        store.save(renamed.clone()).unwrap();

        let reopened = ProfileStore::new(store.path.clone());
        assert_eq!(reopened.list().unwrap(), [renamed, second.clone()]);
        reopened.delete(&first.id).unwrap();
        reopened.delete(&first.id).unwrap();
        assert_eq!(store.list().unwrap(), [second]);
        assert!(store.get(&first.id).is_err());
        assert!(store.save(first).is_err());
    }

    #[test]
    fn rejects_invalid_profiles() {
        let (_dir, store) = store();
        let ok = sample("이름");
        let bad = [
            sample("  "),
            PrinterProfile {
                host: " ".into(),
                ..ok.clone()
            },
            PrinterProfile {
                port: 0,
                ..ok.clone()
            },
            PrinterProfile { dpi: 0, ..ok },
        ];
        for profile in bad {
            assert!(store.save(profile).is_err());
        }
        assert!(!store.path.exists());
    }

    #[test]
    fn broken_file_is_not_overwritten() {
        let (_dir, store) = store();
        fs::create_dir_all(store.path.parent().unwrap()).unwrap();
        fs::write(&store.path, "{ 깨짐").unwrap();
        assert!(store.list().is_err());
        assert!(store.save(sample("이름")).is_err());
        assert_eq!(fs::read_to_string(&store.path).unwrap(), "{ 깨짐");
    }

    #[test]
    fn concurrent_saves_keep_every_profile() {
        let (_dir, store) = store();
        std::thread::scope(|scope| {
            for i in 0..8 {
                let store = &store;
                scope.spawn(move || store.save(sample(&format!("프린터 {i}"))).unwrap());
            }
        });
        assert_eq!(store.list().unwrap().len(), 8);
    }

    #[test]
    fn json_matches_frontend_contract() {
        let json = serde_json::to_value(sample("이름")).unwrap();
        assert_eq!(
            json,
            serde_json::json!({
                "id": "", "name": "이름", "driver": "zpl_tcp",
                "host": " 192.0.2.10 ", "port": 9100, "dpi": 203
            })
        );
    }
}

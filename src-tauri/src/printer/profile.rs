//! 프린터 프로필 저장 (앱 설정 폴더의 printers.json)

use std::{
    fs,
    io::{ErrorKind, Write},
    path::PathBuf,
    sync::{Mutex, MutexGuard, PoisonError},
};

use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::{fields::Values, language::MediaOptions};

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterProfile {
    /// 새로 만들 때는 비어 있다
    pub id: String,
    pub name: String,
    pub language: String,
    pub transport: TransportConfig,
    pub dpi: u32,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub media: Option<MediaOptions>,
    /// 언어별 추가 설정
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub options: Option<Values>,
}

/// `{ kind: "tcp", host, port }`처럼 연결 방식의 칸이 `kind`와 나란히 놓인다
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct TransportConfig {
    pub kind: String,
    #[serde(flatten)]
    pub values: Values,
}

/// 언어와 연결을 나누기 전의 모양
#[derive(Deserialize)]
struct LegacyProfile {
    id: String,
    name: String,
    driver: LegacyDriver,
    host: String,
    port: u16,
    dpi: u32,
}

#[derive(Deserialize)]
#[serde(rename_all = "snake_case")]
enum LegacyDriver {
    ZplTcp,
}

impl From<LegacyProfile> for PrinterProfile {
    fn from(old: LegacyProfile) -> Self {
        let LegacyDriver::ZplTcp = old.driver;
        let mut values = Values::new();
        values.insert("host".into(), old.host.into());
        values.insert("port".into(), old.port.into());
        Self {
            id: old.id,
            name: old.name,
            language: "zpl".into(),
            transport: TransportConfig {
                kind: "tcp".into(),
                values,
            },
            dpi: old.dpi,
            media: None,
            options: None,
        }
    }
}

fn parse(text: &str) -> serde_json::Result<Vec<PrinterProfile>> {
    serde_json::from_str::<Vec<Value>>(text)?
        .into_iter()
        .map(|value| {
            if value.get("driver").is_some() {
                serde_json::from_value::<LegacyProfile>(value).map(Into::into)
            } else {
                serde_json::from_value(value)
            }
        })
        .collect()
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

    /// 값은 `Registry::check`를 거친 것이어야 한다
    pub fn save(&self, mut profile: PrinterProfile) -> Result<PrinterProfile, String> {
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
        parse(&text).map_err(|e| {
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
    use serde_json::json;

    use super::*;

    fn sample(name: &str) -> PrinterProfile {
        serde_json::from_value(json!({
            "id": "", "name": name, "language": "zpl", "dpi": 203,
            "transport": { "kind": "tcp", "host": "192.0.2.10", "port": 9100 }
        }))
        .unwrap()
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
    fn old_file_moves_to_the_new_shape() {
        let (_dir, store) = store();
        fs::create_dir_all(store.path.parent().unwrap()).unwrap();
        let old = r#"[
            {"id":"a","name":"하나","driver":"zpl_tcp","host":"192.0.2.10","port":9101,"dpi":200},
            {"id":"b","name":"둘","language":"tspl","transport":{"kind":"tcp","host":"192.0.2.11","port":9100},"dpi":300}
        ]"#;
        fs::write(&store.path, old).unwrap();

        let profiles = store.list().unwrap();
        let moved = json!({
            "id": "a", "name": "하나", "language": "zpl", "dpi": 200,
            "transport": { "kind": "tcp", "host": "192.0.2.10", "port": 9101 }
        });
        assert_eq!(serde_json::to_value(&profiles[0]).unwrap(), moved);
        assert_eq!(profiles[1].language, "tspl");

        // 다음 저장 때 파일도 새 모양이 된다
        store.save(sample("셋")).unwrap();
        let saved: Value = serde_json::from_str(&fs::read_to_string(&store.path).unwrap()).unwrap();
        assert_eq!(saved[0], moved);
        assert_eq!(saved.as_array().unwrap().len(), 3);
    }

    #[test]
    fn unknown_language_or_transport_is_kept() {
        let (_dir, store) = store();
        let mut newer = sample("새 버전에서 만든 것");
        newer.language = "future".into();
        newer.transport.kind = "telepathy".into();
        let newer = store.save(newer).unwrap();
        let other = store.save(sample("다른 것")).unwrap();
        assert_eq!(store.list().unwrap(), [newer, other]);
    }

    #[test]
    fn json_matches_frontend_contract() {
        let full = json!({
            "id": "a", "name": "이름", "language": "tspl", "dpi": 203,
            "transport": { "kind": "tcp", "host": "192.0.2.10", "port": 9100 },
            "media": { "kind": "gap", "gapMm": 2.5, "density": 8, "speed": 4 },
            "options": { "direction": "1" }
        });
        let profile: PrinterProfile = serde_json::from_value(full.clone()).unwrap();
        assert_eq!(serde_json::to_value(&profile).unwrap(), full);

        let mut empty = full;
        empty["media"] = Value::Null;
        empty["options"] = Value::Null;
        let profile: PrinterProfile = serde_json::from_value(empty).unwrap();
        assert_eq!((profile.media, profile.options), (None, None));
    }
}

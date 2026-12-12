//! 프린터 한 대 = 언어 x 연결 x 설정.
//! 새 언어는 `language/`, 새 연결은 `transport/`에 파일을 하나 더하고 `registry.rs`에 등록한다.

mod fields;
pub mod language;
pub mod profile;
pub mod registry;
mod transport;

use std::sync::Arc;

use serde::Serialize;

use crate::mono::MonoBitmap;
use fields::normalize;
use language::{Language, PrintSettings, send_message};
use profile::PrinterProfile;
use registry::Registry;
use transport::Transport;

/// 언어가 알 수 없는 칸은 없음
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterStatus {
    pub online: bool,
    pub ready: bool,
    pub paused: Option<bool>,
    pub paper_out: Option<bool>,
    pub ribbon_out: Option<bool>,
    pub head_open: Option<bool>,
    pub label_width_dots: Option<u32>,
    pub label_length_dots: Option<u32>,
    pub message: String,
}

impl PrinterStatus {
    fn offline(message: String) -> Self {
        Self {
            message,
            ..Default::default()
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintResult {
    /// 보낸 라벨 장수 (장마다 copies를 더한 값)
    pub sent: u32,
}

/// 같은 그림을 몇 장 찍을지
#[derive(Debug, Clone)]
pub struct PrintJob {
    pub bitmap: Arc<MonoBitmap>,
    pub copies: u32,
}

/// 프로필대로 언어와 연결을 묶은 것. 모두 끝날 때까지 막으므로 UI 스레드 밖에서 부른다
pub struct Printer<'a> {
    language: &'a dyn Language,
    transport: Box<dyn Transport>,
    bidirectional: bool,
    settings: PrintSettings,
}

impl<'a> Printer<'a> {
    /// 프로필 파일은 사람이 고칠 수도 있어 저장할 때 한 검사를 다시 한다
    pub fn new(registry: &'a Registry, profile: PrinterProfile) -> Result<Self, String> {
        let language = registry.language(&profile.language)?;
        let kind = registry.transport(&profile.transport.kind)?;
        let values = normalize(&kind.fields(), profile.transport.values)?;
        let media = profile.media.unwrap_or_default();
        language.capabilities().check_media(&media)?;
        Ok(Self {
            language,
            transport: kind.create(&values)?,
            bidirectional: kind.bidirectional(),
            settings: PrintSettings {
                dpi: profile.dpi,
                media,
                options: normalize(&language.options(), profile.options.unwrap_or_default())?,
            },
        })
    }

    /// 연결이 안 되는 것도 정상 결과다 (`online: false`와 설명)
    pub fn status(&self) -> Result<PrinterStatus, String> {
        if !self.language.capabilities().status || !self.bidirectional {
            return Err("이 프린터는 상태를 조회할 수 없습니다.".into());
        }
        Ok(match self.transport.open() {
            Ok(mut conn) => self.language.status(&mut *conn),
            Err(message) => PrinterStatus::offline(message),
        })
    }

    /// 순서대로, 장마다 정해진 장수만큼 인쇄한다
    pub fn print(&self, jobs: &[PrintJob]) -> Result<(), String> {
        let jobs = expand(self.language, jobs);
        let total = jobs.len();
        let mut conn = (self.transport.open())
            .map_err(|e| format!("{e} {total}장 중 1번째 장부터 보내지 못했습니다."))?;
        self.language.print(&mut *conn, &jobs, &self.settings)?;
        conn.close().map_err(|e| send_message(&e, total, total))
    }

    pub fn export(&self, jobs: &[PrintJob]) -> Result<(Vec<u8>, &'static str), String> {
        export(self.language, jobs, &self.settings)
    }
}

/// 인쇄할 때와 같은 명령과 그 파일의 확장자
pub fn export(
    language: &dyn Language,
    jobs: &[PrintJob],
    settings: &PrintSettings,
) -> Result<(Vec<u8>, &'static str), String> {
    language
        .encode(&expand(language, jobs), settings)
        .zip(language.capabilities().export_extension)
        .ok_or_else(|| {
            format!(
                "{} 프린터의 명령은 파일로 저장할 수 없습니다.",
                language.name()
            )
        })
}

/// 장수 명령이 없는 언어에는 같은 장을 그만큼 늘어놓는다
fn expand(language: &dyn Language, jobs: &[PrintJob]) -> Vec<PrintJob> {
    if language.capabilities().copies {
        return jobs.to_vec();
    }
    jobs.iter()
        .flat_map(|job| {
            let one = PrintJob {
                copies: 1,
                ..job.clone()
            };
            std::iter::repeat_n(one, job.copies as usize)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;
    use language::Capabilities;
    use transport::{Connection, memory::Memory, read_until};

    pub fn job(width: u32, height: u32, data: &[u8], copies: u32) -> PrintJob {
        PrintJob {
            bitmap: Arc::new(MonoBitmap {
                width,
                height,
                data: data.to_vec(),
            }),
            copies,
        }
    }

    /// 장마다 응답을 확인해야 하고 장수 명령이 없는 프린터
    struct Chatty;

    impl Language for Chatty {
        fn id(&self) -> &'static str {
            "chatty"
        }

        fn name(&self) -> &'static str {
            "대화형"
        }

        fn capabilities(&self) -> Capabilities {
            Capabilities {
                dpi: &[203],
                status: false,
                copies: false,
                media_kinds: &[],
                gap_length: false,
                density: None,
                speed: None,
                export_extension: None,
                experimental: true,
            }
        }

        fn print(
            &self,
            conn: &mut dyn Connection,
            jobs: &[PrintJob],
            _: &PrintSettings,
        ) -> Result<(), String> {
            for (i, job) in jobs.iter().enumerate() {
                assert_eq!(job.copies, 1);
                let wait = std::time::Duration::from_secs(1);
                conn.write_all(&job.bitmap.data)
                    .and_then(|()| conn.write_all(b"?"))
                    .and_then(|()| read_until(conn, wait, |b| b.ends_with(b"ok")))
                    .map_err(|e| send_message(&e, i + 1, jobs.len()))?;
            }
            Ok(())
        }
    }

    fn profile(language: &str, transport: Value) -> PrinterProfile {
        serde_json::from_value(json!({
            "id": "x", "name": "이름", "language": language,
            "transport": transport, "dpi": 203
        }))
        .unwrap()
    }

    fn memory(language: &str) -> PrinterProfile {
        profile(language, json!({ "kind": "memory" }))
    }

    #[test]
    fn repeats_pages_when_language_has_no_copies() {
        let printer = Memory::default().reply(b"?", b"ok");
        let registry = Registry::with(Chatty, printer.clone());
        let jobs = [job(8, 1, b"a", 3), job(8, 1, b"b", 1)];
        Printer::new(&registry, memory("chatty"))
            .unwrap()
            .print(&jobs)
            .unwrap();
        assert_eq!(printer.written(), b"a?a?a?b?");
        assert!(printer.closed());
    }

    #[test]
    fn interactive_language_reports_silent_printer() {
        let registry = Registry::with(Chatty, Memory::default());
        let printer = Printer::new(&registry, memory("chatty")).unwrap();
        let error = printer.print(&[job(8, 1, b"a", 2)]).unwrap_err();
        assert!(error.contains("2장 중 1번째 장"), "{error}");
    }

    #[test]
    fn rejects_requests_beyond_capabilities() {
        let device = Memory::default();
        let registry = Registry::with(Chatty, device.clone());
        let printer = Printer::new(&registry, memory("chatty")).unwrap();
        assert!(printer.status().is_err());
        assert!(printer.export(&[job(8, 1, b"a", 1)]).is_err());

        let mut dark = memory("chatty");
        dark.media = Some(language::MediaOptions {
            density: Some(1),
            ..Default::default()
        });
        assert!(Printer::new(&registry, dark).is_err());

        // 언어는 상태를 알지만 연결이 응답을 못 읽는 경우
        let to_file = profile("zpl", json!({ "kind": "file", "path": "/없는 폴더/a.zpl" }));
        let printer = Printer::new(&registry, to_file).unwrap();
        assert!(printer.status().is_err());
        assert!(printer.print(&[job(8, 1, b"a", 1)]).is_err());
        assert!(device.written().is_empty());
    }

    #[test]
    fn unreachable_printer_is_offline_not_error() {
        let registry = Registry::with(Chatty, Memory::default().refuse());
        let printer = Printer::new(&registry, memory("zpl")).unwrap();
        let status = printer.status().unwrap();
        assert!(!status.online);
        assert_eq!(status.message, "연결하지 못했습니다.");
        assert_eq!(status.paper_out, None);
        let error = printer.print(&[job(8, 1, b"a", 1)]).unwrap_err();
        assert!(error.contains("1장 중 1번째 장부터"), "{error}");
    }

    #[test]
    fn prints_to_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("label.zpl");
        std::fs::write(&path, vec![b'x'; 1000]).unwrap();
        let registry = Registry::default();
        let profile = profile(
            "zpl",
            json!({ "kind": "file", "path": path.to_str().unwrap() }),
        );
        let printer = Printer::new(&registry, profile).unwrap();
        let jobs = [job(8, 1, &[0xF0], 2)];
        printer.print(&jobs).unwrap();
        let (bytes, extension) = printer.export(&jobs).unwrap();
        assert_eq!(extension, "zpl");
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
    }
}

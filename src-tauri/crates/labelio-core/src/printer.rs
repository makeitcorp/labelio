//! 프린터 한 대 = 언어 x 연결 x 설정.

use std::{
    io::{self, ErrorKind},
    sync::Arc,
    time::Duration,
};

use serde::Serialize;

use crate::{
    fields::normalize,
    language::{Language, PrintSettings, check_settings, send_message},
    mono::MonoBitmap,
    profile::PrinterProfile,
    registry::Registry,
    transport::{Connection, Transport},
};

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
    pub fn offline(message: String) -> Self {
        Self {
            message,
            ..Default::default()
        }
    }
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
        Ok(Self {
            language,
            transport: kind.create(&values)?,
            bidirectional: kind.bidirectional(),
            settings: check_settings(language, profile.dpi, profile.media, profile.options)?,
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
        .ok_or_else(|| no_file(language))
}

/// `export`와 같은 바이트를 보내는 단위(장)로 나눈 것. 연결을 직접 다루는 웹에서 쓴다
pub fn chunks(
    language: &dyn Language,
    jobs: &[PrintJob],
    settings: &PrintSettings,
) -> Result<(Vec<Vec<u8>>, &'static str), String> {
    let extension = (language.capabilities().export_extension).ok_or_else(|| no_file(language))?;
    let mut recorder = Recorder(Vec::new());
    language.print(&mut recorder, &expand(language, jobs), settings)?;
    Ok((recorder.0, extension))
}

fn no_file(language: &dyn Language) -> String {
    format!(
        "{} 프린터의 명령은 파일로 저장할 수 없습니다.",
        language.name()
    )
}

struct Recorder(Vec<Vec<u8>>);

impl Connection for Recorder {
    fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        self.0.push(data.to_vec());
        Ok(())
    }

    fn read(&mut self, _: &mut [u8], _: &mut Duration) -> io::Result<usize> {
        Err(ErrorKind::Unsupported.into())
    }

    fn close(self: Box<Self>) -> io::Result<()> {
        Ok(())
    }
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
pub mod tests {
    use serde_json::json;

    use super::*;
    use crate::{
        language::{self, Capabilities, MediaOptions},
        transport::{memory::Memory, read_until},
    };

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

    fn registry(device: &Memory) -> Registry {
        let mut languages = language::builtin();
        languages.push(Box::new(Chatty));
        Registry::new(languages, vec![Box::new(device.clone())])
    }

    fn memory(language: &str) -> PrinterProfile {
        serde_json::from_value(json!({
            "id": "x", "name": "이름", "language": language,
            "transport": { "kind": "memory" }, "dpi": 203
        }))
        .unwrap()
    }

    #[test]
    fn repeats_pages_when_language_has_no_copies() {
        let printer = Memory::default().reply(b"?", b"ok");
        let registry = registry(&printer);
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
        let registry = registry(&Memory::default());
        let printer = Printer::new(&registry, memory("chatty")).unwrap();
        let error = printer.print(&[job(8, 1, b"a", 2)]).unwrap_err();
        assert!(error.contains("2장 중 1번째 장"), "{error}");
    }

    #[test]
    fn rejects_requests_beyond_capabilities() {
        let device = Memory::default();
        let registry = registry(&device);
        let printer = Printer::new(&registry, memory("chatty")).unwrap();
        assert!(printer.status().is_err());
        assert!(printer.export(&[job(8, 1, b"a", 1)]).is_err());

        let mut dark = memory("chatty");
        dark.media = Some(MediaOptions {
            density: Some(1),
            ..Default::default()
        });
        assert!(Printer::new(&registry, dark).is_err());

        assert!(device.written().is_empty());
    }

    #[test]
    fn unreachable_printer_is_offline_not_error() {
        let registry = registry(&Memory::default().refuse());
        let printer = Printer::new(&registry, memory("zpl")).unwrap();
        let status = printer.status().unwrap();
        assert!(!status.online);
        assert_eq!(status.message, "연결하지 못했습니다.");
        assert_eq!(status.paper_out, None);
        let error = printer.print(&[job(8, 1, b"a", 1)]).unwrap_err();
        assert!(error.contains("1장 중 1번째 장부터"), "{error}");
    }

    #[test]
    fn status_matches_frontend_contract() {
        let json = serde_json::to_value(PrinterStatus::default()).unwrap();
        assert_eq!(
            json,
            json!({
                "online": false, "ready": false, "paused": null, "paperOut": null,
                "ribbonOut": null, "headOpen": null, "labelWidthDots": null,
                "labelLengthDots": null, "message": ""
            })
        );
    }

    #[test]
    fn chunks_join_into_the_exported_file() {
        let settings = PrintSettings {
            dpi: 203,
            ..Default::default()
        };
        let jobs = [job(8, 1, b"a", 2), job(8, 1, b"b", 1)];
        for language in language::builtin() {
            let (chunks, extension) = chunks(&*language, &jobs, &settings).unwrap();
            assert_eq!(chunks.len(), jobs.len(), "{}", language.id());
            let file = (chunks.concat(), extension);
            assert_eq!(file, export(&*language, &jobs, &settings).unwrap());
        }
        assert!(chunks(&Chatty, &jobs, &settings).is_err());
    }
}

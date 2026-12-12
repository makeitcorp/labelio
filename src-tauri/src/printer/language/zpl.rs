//! ZPL (지브라 계열). 프린터 내장 글꼴이나 바코드 명령은 쓰지 않는다.

use std::{io, time::Duration};

use super::{
    Capabilities, Language, MediaKind, PrintJob, PrintSettings, PrinterStatus, Range, query_failed,
    send_each,
};
use crate::{
    mono::MonoBitmap,
    printer::transport::{Connection, read_until},
};

const STX: u8 = 0x02;
const ETX: u8 = 0x03;
/// `~HS` 응답은 STX..ETX로 싸인 3줄이다
const HS_LINES: usize = 3;
const GETVARS: &[u8] = b"! U1 getvar \"ezpl.print_width\"\r\n! U1 getvar \"zpl.label_length\"\r\n";
const REPLY_TIMEOUT: Duration = Duration::from_secs(3);

pub struct Zpl;

impl Language for Zpl {
    fn id(&self) -> &'static str {
        "zpl"
    }

    fn name(&self) -> &'static str {
        "ZPL (지브라 계열)"
    }

    fn capabilities(&self) -> Capabilities {
        Capabilities {
            dpi: &[203, 300, 600],
            status: true,
            copies: true,
            media_kinds: &[MediaKind::Gap, MediaKind::Mark, MediaKind::Continuous],
            gap_length: false,
            density: Some(Range { min: 0, max: 30 }),
            speed: Some(Range { min: 1, max: 14 }),
            export_extension: Some("zpl"),
            experimental: false,
        }
    }

    fn print(
        &self,
        conn: &mut dyn Connection,
        jobs: &[PrintJob],
        settings: &PrintSettings,
    ) -> Result<(), String> {
        send_each(conn, jobs, |index, job| label(index, job, settings))
    }

    fn status(&self, conn: &mut dyn Connection) -> PrinterStatus {
        query_status(conn).unwrap_or_else(|e| query_failed(&e))
    }

    fn encode(&self, jobs: &[PrintJob], settings: &PrintSettings) -> Option<Vec<u8>> {
        let labels = jobs.iter().enumerate();
        Some(
            labels
                .flat_map(|(i, job)| label(i, job, settings))
                .collect(),
        )
    }
}

/// 용지 설정은 프린터에 남으므로 첫 장에만 싣는다
fn label(index: usize, job: &PrintJob, settings: &PrintSettings) -> Vec<u8> {
    let (mut before, mut inside) = (String::new(), String::new());
    if index == 0 {
        let media = &settings.media;
        if let Some(density) = media.density {
            before = format!("~SD{density:02}");
        }
        if let Some(kind) = media.kind {
            inside += match kind {
                MediaKind::Gap => "^MNY",
                MediaKind::Mark => "^MNM",
                MediaKind::Continuous => "^MNN",
            };
        }
        if let Some(speed) = media.speed {
            inside += &format!("^PR{speed}");
        }
    }
    let MonoBitmap { width, height, .. } = *job.bitmap;
    format!(
        "{before}^XA{inside}^PW{width}^LL{height}^LH0,0^FO0,0{}^FS^PQ{}^XZ",
        graphic_field(&job.bitmap),
        job.copies
    )
    .into_bytes()
}

/// 압축을 넣게 되면 여기만 바꾼다
fn graphic_field(bitmap: &MonoBitmap) -> String {
    let total = bitmap.data.len();
    format!(
        "^GFA,{total},{total},{},{}",
        bitmap.bytes_per_row(),
        hex(&bitmap.data)
    )
}

fn hex(data: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789ABCDEF";
    let mut out = String::with_capacity(data.len() * 2);
    for byte in data {
        out.push(DIGITS[usize::from(byte >> 4)] as char);
        out.push(DIGITS[usize::from(byte & 0x0F)] as char);
    }
    out
}

fn query_status(conn: &mut dyn Connection) -> io::Result<PrinterStatus> {
    conn.write_all(b"~HS\r\n")?;
    let reply = read_until(conn, REPLY_TIMEOUT, |buf| count(buf, ETX) >= HS_LINES)?;
    let Some(host_status) = HostStatus::parse(&reply) else {
        return Ok(PrinterStatus::offline(
            "연결은 됐지만 상태 응답을 알아볼 수 없습니다. ZPL 프린터인지 확인해 주세요.".into(),
        ));
    };

    // SGD를 모르는 기종도 있으니 라벨 크기를 못 읽는 것은 오류가 아니다
    let (width, length) = conn
        .write_all(GETVARS)
        .and_then(|()| read_until(conn, REPLY_TIMEOUT, |buf| count(buf, b'"') >= 4))
        .map(|reply| parse_getvars(&reply))
        .unwrap_or_default();
    Ok(host_status.into_status(width, length))
}

fn count(buf: &[u8], byte: u8) -> usize {
    buf.iter().filter(|b| **b == byte).count()
}

#[derive(Debug, PartialEq, Eq)]
struct HostStatus {
    paper_out: bool,
    paused: bool,
    head_open: bool,
    ribbon_out: bool,
    label_length: Option<u32>,
}

impl HostStatus {
    /// 1번 줄: 통신설정,용지없음,일시정지,라벨길이,...
    /// 2번 줄: 기능설정,미사용,헤드열림,리본없음,...
    fn parse(reply: &[u8]) -> Option<Self> {
        let text = String::from_utf8_lossy(reply);
        let lines: Vec<Vec<&str>> = text
            .split(STX as char)
            .skip(1)
            .filter_map(|part| part.split_once(ETX as char))
            .map(|(line, _)| line.split(',').map(str::trim).collect())
            .collect();
        let [first, second, _] = lines.as_slice() else {
            return None;
        };
        let flag = |line: &[&str], index: usize| match line.get(index).copied() {
            Some("0") => Some(false),
            Some("1") => Some(true),
            _ => None,
        };
        Some(Self {
            paper_out: flag(first, 1)?,
            paused: flag(first, 2)?,
            head_open: flag(second, 2)?,
            ribbon_out: flag(second, 3)?,
            label_length: first.get(3).and_then(|v| positive(v)),
        })
    }

    fn into_status(self, width: Option<u32>, length: Option<u32>) -> PrinterStatus {
        let problems: Vec<&str> = [
            (self.head_open, "헤드 열림"),
            (self.paper_out, "용지 없음"),
            (self.ribbon_out, "리본 없음"),
            (self.paused, "일시정지"),
        ]
        .into_iter()
        .filter_map(|(on, label)| on.then_some(label))
        .collect();
        PrinterStatus {
            online: true,
            ready: problems.is_empty(),
            paused: Some(self.paused),
            paper_out: Some(self.paper_out),
            ribbon_out: Some(self.ribbon_out),
            head_open: Some(self.head_open),
            label_width_dots: width,
            label_length_dots: length.or(self.label_length),
            message: if problems.is_empty() {
                "인쇄할 수 있습니다.".into()
            } else {
                format!("확인 필요: {}", problems.join(", "))
            },
        }
    }
}

/// getvar 두 개의 응답 `"832""160"`. 모르는 변수는 `"?"`로 온다
fn parse_getvars(reply: &[u8]) -> (Option<u32>, Option<u32>) {
    let text = String::from_utf8_lossy(reply);
    let mut values = text.split('"').skip(1).step_by(2).map(positive);
    (values.next().flatten(), values.next().flatten())
}

fn positive(value: &str) -> Option<u32> {
    value.trim().parse().ok().filter(|v| *v > 0)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::printer::{language::MediaOptions, tests::job, transport::memory::Memory};

    const READY: &[u8] = b"\x02030,0,0,0160,000,0,0,0,000,0,0,0\x03\r\n\
        \x02000,0,0,0,1,2,4,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n";

    fn encode(jobs: &[PrintJob], media: MediaOptions) -> String {
        let settings = PrintSettings {
            media,
            ..Default::default()
        };
        String::from_utf8(Zpl.encode(jobs, &settings).unwrap()).unwrap()
    }

    #[test]
    fn encodes_exact_string() {
        assert_eq!(
            encode(&[job(8, 2, &[0xA5, 0x0F], 1)], MediaOptions::default()),
            "^XA^PW8^LL2^LH0,0^FO0,0^GFA,2,2,1,A50F^FS^PQ1^XZ"
        );
    }

    #[test]
    fn pads_rows_when_width_is_not_multiple_of_eight() {
        let jobs = [job(10, 2, &[0xFF, 0xC0, 0x00, 0x40], 3)];
        assert_eq!(
            encode(&jobs, MediaOptions::default()),
            "^XA^PW10^LL2^LH0,0^FO0,0^GFA,4,4,2,FFC00040^FS^PQ3^XZ"
        );
    }

    #[test]
    fn media_settings_go_with_the_first_label_only() {
        let media = MediaOptions {
            kind: Some(MediaKind::Mark),
            gap_mm: None,
            density: Some(7),
            speed: Some(4),
        };
        assert_eq!(
            encode(&[job(8, 1, &[1], 1), job(8, 1, &[2], 1)], media),
            "~SD07^XA^MNM^PR4^PW8^LL1^LH0,0^FO0,0^GFA,1,1,1,01^FS^PQ1^XZ\
             ^XA^PW8^LL1^LH0,0^FO0,0^GFA,1,1,1,02^FS^PQ1^XZ"
        );
    }

    #[test]
    fn prints_the_same_bytes_as_the_exported_file() {
        let jobs = [job(8, 1, &[0xF0], 3), job(8, 1, &[0x0F], 1)];
        let mut printer = Memory::default();
        Zpl.print(&mut printer, &jobs, &PrintSettings::default())
            .unwrap();
        let written = String::from_utf8(printer.written()).unwrap();
        assert_eq!(
            written,
            "^XA^PW8^LL1^LH0,0^FO0,0^GFA,1,1,1,F0^FS^PQ3^XZ\
             ^XA^PW8^LL1^LH0,0^FO0,0^GFA,1,1,1,0F^FS^PQ1^XZ"
        );
        assert_eq!(written, encode(&jobs, MediaOptions::default()));
    }

    #[test]
    fn print_reports_which_page_failed() {
        let mut printer = Memory::default().fail_after(60);
        let jobs = [job(8, 1, &[1], 1), job(8, 1, &[2], 1)];
        let error = Zpl
            .print(&mut printer, &jobs, &PrintSettings::default())
            .unwrap_err();
        assert!(error.contains("2장 중 2번째 장"), "{error}");
    }

    #[test]
    fn parses_host_status_flags() {
        assert_eq!(
            HostStatus::parse(READY).unwrap(),
            HostStatus {
                paper_out: false,
                paused: false,
                head_open: false,
                ribbon_out: false,
                label_length: Some(160),
            }
        );
        let reply = b"\x02030,1,1,0000,000,0,0,0,000,0,0,0\x03\r\n\
            \x02000,0,1,1,1,2,4,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n";
        let status = HostStatus::parse(reply).unwrap().into_status(None, None);
        assert!(status.online && !status.ready);
        for flag in [
            status.paper_out,
            status.paused,
            status.head_open,
            status.ribbon_out,
        ] {
            assert_eq!(flag, Some(true));
        }
        assert_eq!(status.label_length_dots, None);
        assert_eq!(
            status.message,
            "확인 필요: 헤드 열림, 용지 없음, 리본 없음, 일시정지"
        );

        assert_eq!(HostStatus::parse(b""), None);
        assert_eq!(HostStatus::parse(b"\x02a\x03\x02b\x03\x02c\x03"), None);
    }

    #[test]
    fn parses_getvar_replies() {
        assert_eq!(parse_getvars(b"\"832\"\"160\""), (Some(832), Some(160)));
        assert_eq!(parse_getvars(b"\"?\"\r\n\"160\"\r\n"), (None, Some(160)));
        assert_eq!(parse_getvars(b""), (None, None));
    }

    #[test]
    fn status_reads_flags_and_label_size() {
        let mut printer = Memory::default()
            .reply(b"~HS\r\n", READY)
            .reply(GETVARS, b"\"480\"\"320\"");
        let status = Zpl.status(&mut printer);
        assert!(status.online && status.ready);
        assert_eq!(status.label_width_dots, Some(480));
        assert_eq!(status.label_length_dots, Some(320));
        assert_eq!(printer.written(), [b"~HS\r\n", GETVARS].concat());
    }

    #[test]
    fn status_works_without_getvar_support() {
        let status = Zpl.status(&mut Memory::default().reply(b"~HS\r\n", READY));
        assert!(status.online && status.ready);
        assert_eq!(status.label_width_dots, None);
        assert_eq!(status.label_length_dots, Some(160));
    }

    #[test]
    fn silent_or_unknown_printer_is_offline() {
        let status = Zpl.status(&mut Memory::default());
        assert!(!status.online && !status.ready);
        assert!(
            status.message.contains("응답하지 않습니다"),
            "{}",
            status.message
        );

        let status = Zpl.status(&mut Memory::default().reply(b"~HS\r\n", b"\x03\x03\x03"));
        assert!(!status.online);
        assert!(
            status.message.contains("알아볼 수 없습니다"),
            "{}",
            status.message
        );
    }
}

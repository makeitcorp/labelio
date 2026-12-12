//! TSPL/TSPL2 (TSC 계열). 근거는 TSC의 「TSPL/TSPL2 Programming Manual」(2025).
//! 실제 프린터로 시험한 적이 없다.

use std::{io, time::Duration};

use super::{
    Capabilities, Language, MediaKind, PrintJob, PrintSettings, PrinterStatus, Range, query_failed,
    send_each,
};
use crate::printer::{
    fields::{FieldDef, text},
    transport::{Connection, read_until},
};

const REPLY_TIMEOUT: Duration = Duration::from_secs(3);

pub struct Tspl;

impl Language for Tspl {
    fn id(&self) -> &'static str {
        "tspl"
    }

    fn name(&self) -> &'static str {
        "TSPL (TSC 계열)"
    }

    fn capabilities(&self) -> Capabilities {
        Capabilities {
            dpi: &[203, 300, 600],
            status: true,
            copies: true,
            media_kinds: &[MediaKind::Gap, MediaKind::Mark, MediaKind::Continuous],
            gap_length: true,
            density: Some(Range { min: 0, max: 15 }),
            speed: Some(Range { min: 1, max: 18 }),
            export_extension: Some("tspl"),
            experimental: true,
        }
    }

    fn options(&self) -> Vec<FieldDef> {
        vec![FieldDef::select(
            "direction",
            "인쇄 방향",
            &[
                ("0", "기본 (DIRECTION 0)"),
                ("1", "180도 회전 (DIRECTION 1)"),
            ],
        )]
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
    let bitmap = &job.bitmap;
    let per_mm = dots_per_mm(settings.dpi);
    // 도트 단위 SIZE는 옛 펌웨어에 없어 mm로 적는다
    let mut lines = vec![format!(
        "SIZE {} mm,{} mm",
        mm(f64::from(bitmap.width) / per_mm),
        mm(f64::from(bitmap.height) / per_mm)
    )];
    if index == 0 {
        let media = &settings.media;
        let gap = mm(media.gap_mm.unwrap_or_default());
        lines.extend(media.kind.map(|kind| match kind {
            MediaKind::Gap => format!("GAP {gap} mm,0 mm"),
            MediaKind::Mark => format!("BLINE {gap} mm,0 mm"),
            MediaKind::Continuous => "GAP 0,0".into(),
        }));
        lines.extend(media.speed.map(|n| format!("SPEED {n}")));
        lines.extend(media.density.map(|n| format!("DENSITY {n}")));
        lines.extend(text(&settings.options, "direction").map(|n| format!("DIRECTION {n}")));
    }
    lines.push("CLS".into());

    let mut out = Vec::with_capacity(bitmap.data.len() + 200);
    for line in lines {
        out.extend_from_slice(line.as_bytes());
        out.extend_from_slice(b"\r\n");
    }
    out.extend_from_slice(
        format!("BITMAP 0,0,{},{},0,", bitmap.bytes_per_row(), bitmap.height).as_bytes(),
    );
    // TSPL은 0이 검정이라 뒤집는다. 줄 끝 채움 비트도 1(흰색)이 된다
    out.extend(bitmap.data.iter().map(|byte| !byte));
    out.extend_from_slice(format!("\r\nPRINT 1,{}\r\n", job.copies).as_bytes());
    out
}

/// 설명서가 정한 환산. 300dpi와 600dpi는 실제 비율과 조금 다르다
fn dots_per_mm(dpi: u32) -> f64 {
    match dpi {
        200 | 203 => 8.0,
        300 => 12.0,
        600 => 24.0,
        _ => f64::from(dpi) / 25.4,
    }
}

fn mm(value: f64) -> f64 {
    (value * 100.0).round() / 100.0
}

fn query_status(conn: &mut dyn Connection) -> io::Result<PrinterStatus> {
    conn.write_all(b"\x1B!?")?;
    let reply = read_until(conn, REPLY_TIMEOUT, |buf| !buf.is_empty())?;
    Ok(parse_status(reply[0]))
}

fn parse_status(byte: u8) -> PrinterStatus {
    const PRINTING: u8 = 0x20;
    let on = |bit: u8| byte & bit != 0;
    let problems: Vec<&str> = [
        (0x01, "헤드 열림"),
        (0x02, "용지 걸림"),
        (0x04, "용지 없음"),
        (0x08, "리본 없음"),
        (0x10, "일시정지"),
        // 0x40은 설명서에 없는 값이라 문제로 본다
        (0x40 | 0x80, "그 밖의 오류"),
    ]
    .into_iter()
    .filter_map(|(bit, label)| on(bit).then_some(label))
    .collect();
    PrinterStatus {
        online: true,
        ready: problems.is_empty(),
        paused: Some(on(0x10)),
        paper_out: Some(on(0x04)),
        ribbon_out: Some(on(0x08)),
        head_open: Some(on(0x01)),
        label_width_dots: None,
        label_length_dots: None,
        message: if !problems.is_empty() {
            format!("확인 필요: {}", problems.join(", "))
        } else if on(PRINTING) {
            "인쇄 중입니다.".into()
        } else {
            "인쇄할 수 있습니다.".into()
        },
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::printer::{
        fields::Values, language::MediaOptions, tests::job, transport::memory::Memory,
    };

    fn settings(media: MediaOptions) -> PrintSettings {
        PrintSettings {
            dpi: 203,
            media,
            options: Values::new(),
        }
    }

    #[test]
    fn prints_exact_bytes() {
        let mut printer = Memory::default();
        // 10도트 폭: 남는 6비트는 흰색이어야 한다
        let jobs = [
            job(10, 2, &[0xFF, 0xC0, 0x00, 0x40], 3),
            job(8, 1, &[0xF0], 1),
        ];
        Tspl.print(&mut printer, &jobs, &settings(MediaOptions::default()))
            .unwrap();
        let expected = [
            b"SIZE 1.25 mm,0.25 mm\r\nCLS\r\nBITMAP 0,0,2,2,0,".as_slice(),
            &[0x00, 0x3F, 0xFF, 0xBF],
            b"\r\nPRINT 1,3\r\n",
            b"SIZE 1 mm,0.13 mm\r\nCLS\r\nBITMAP 0,0,1,1,0,",
            &[0x0F],
            b"\r\nPRINT 1,1\r\n",
        ]
        .concat();
        assert_eq!(printer.written(), expected);
        assert_eq!(
            Tspl.encode(&jobs, &settings(MediaOptions::default())),
            Some(expected)
        );
    }

    #[test]
    fn media_commands_go_with_the_first_label_only() {
        let header = |kind, gap_mm| {
            let mut settings = settings(MediaOptions {
                kind: Some(kind),
                gap_mm,
                density: Some(8),
                speed: Some(4),
            });
            settings.options.insert("direction".into(), "1".into());
            let jobs = [job(8, 8, &[0; 8], 1), job(8, 8, &[0; 8], 1)];
            let bytes = Tspl.encode(&jobs, &settings).unwrap();
            let text = String::from_utf8_lossy(&bytes).into_owned();
            let labels: Vec<&str> = text.split("SIZE 1 mm,1 mm\r\n").collect();
            assert!(labels[2].starts_with("CLS\r\n"), "{text}");
            labels[1].split_once("CLS").unwrap().0.to_owned()
        };
        let rest = "SPEED 4\r\nDENSITY 8\r\nDIRECTION 1\r\n";
        assert_eq!(
            header(MediaKind::Gap, Some(2.5)),
            format!("GAP 2.5 mm,0 mm\r\n{rest}")
        );
        assert_eq!(
            header(MediaKind::Mark, Some(3.0)),
            format!("BLINE 3 mm,0 mm\r\n{rest}")
        );
        assert_eq!(
            header(MediaKind::Continuous, None),
            format!("GAP 0,0\r\n{rest}")
        );
    }

    #[test]
    fn size_uses_the_manual_dots_per_mm() {
        for (dpi, size) in [(203, "50 mm,30 mm"), (300, "33.33 mm,20 mm")] {
            let settings = PrintSettings {
                dpi,
                ..Default::default()
            };
            let bytes = label(0, &job(400, 240, &[0; 50 * 240], 1), &settings);
            assert!(bytes.starts_with(format!("SIZE {size}\r\n").as_bytes()));
        }
        assert_eq!(dots_per_mm(600), 24.0);
    }

    #[test]
    fn reads_status_byte() {
        let status = |byte| Tspl.status(&mut Memory::default().reply(b"\x1B!?", &[byte]));
        let ok = status(0x00);
        assert!(ok.online && ok.ready);
        assert_eq!(ok.paper_out, Some(false));

        let printing = status(0x20);
        assert!(printing.ready);
        assert_eq!(printing.message, "인쇄 중입니다.");

        let bad = status(0x0D);
        assert!(bad.online && !bad.ready);
        assert_eq!(bad.message, "확인 필요: 헤드 열림, 용지 없음, 리본 없음");
        assert_eq!(status(0x10).paused, Some(true));
        assert!(!status(0x02).ready && !status(0x80).ready);

        assert!(!Tspl.status(&mut Memory::default()).online);
    }
}

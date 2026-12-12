//! 언어: 1비트 그림을 그 프린터의 명령으로 바꾸고 상태를 묻는 방법. 어떻게 연결됐는지는 모른다.

mod tspl;
mod zpl;

use std::io;

use serde::{Deserialize, Serialize};

use crate::{
    fields::{FieldDef, Values, normalize},
    printer::{PrintJob, PrinterStatus},
    transport::{Connection, is_timeout},
};

/// 쓸 수 있는 언어. 새 언어는 여기에 한 줄 더한다
pub fn builtin() -> Vec<Box<dyn Language>> {
    vec![Box::new(zpl::Zpl), Box::new(tspl::Tspl)]
}

/// 패킷을 주고받는 프린터도 담을 수 있게 연결을 받아 직접 몬다.
/// 웹에서는 `status`가 처음부터 여러 번 다시 불리므로(`status.rs`) 주고받은 것만 보고 움직여야 한다
pub trait Language: Send + Sync {
    /// 프로필에 저장되므로 한번 정하면 바꾸지 않는다
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    /// 여기서 밝힌 범위 밖의 요청은 이 언어까지 오지 않는다
    fn capabilities(&self) -> Capabilities;

    /// 이 언어에만 있는 설정 칸
    fn options(&self) -> Vec<FieldDef> {
        Vec::new()
    }

    /// `capabilities().copies`가 거짓이면 모든 `copies`가 1로 온다.
    /// 오류는 몇 번째 장에서 멈췄는지 담은 문장이다
    fn print(
        &self,
        conn: &mut dyn Connection,
        jobs: &[PrintJob],
        settings: &PrintSettings,
    ) -> Result<(), String>;

    /// `capabilities().status`가 참일 때만 불린다
    fn status(&self, _conn: &mut dyn Connection) -> PrinterStatus {
        PrinterStatus::offline("상태 조회를 지원하지 않는 프린터입니다.".into())
    }

    /// 연결 없이 만든 명령. 주고받아야만 인쇄되는 프린터는 없음
    fn encode(&self, _jobs: &[PrintJob], _settings: &PrintSettings) -> Option<Vec<u8>> {
        None
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    /// 고를 수 있는 해상도. 첫 값이 기본
    pub dpi: &'static [u32],
    pub status: bool,
    /// 같은 장을 여러 번 찍는 명령이 있는지. 없으면 반복해서 보낸다
    pub copies: bool,
    pub media_kinds: &'static [MediaKind],
    /// 간격·검은 표시의 길이를 알려 줘야 하는지
    pub gap_length: bool,
    pub density: Option<Range>,
    /// 인치/초
    pub speed: Option<Range>,
    /// 명령 파일의 확장자. `encode`를 구현했을 때만
    pub export_extension: Option<&'static str>,
    /// 실제 프린터로 시험한 적이 없음
    pub experimental: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Range {
    pub min: u32,
    pub max: u32,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    /// 라벨 사이에 간격
    Gap,
    /// 뒷면 검은 표시
    Mark,
    /// 연속 용지
    Continuous,
}

/// 없는 값은 프린터에 저장된 설정을 그대로 쓴다
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct MediaOptions {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub kind: Option<MediaKind>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gap_mm: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub density: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub speed: Option<u32>,
}

/// 라벨 크기는 그림의 크기가 곧 라벨의 크기라 따로 두지 않는다
#[derive(Debug, Clone, Default)]
pub struct PrintSettings {
    pub dpi: u32,
    pub media: MediaOptions,
    /// `Language::options`의 값
    pub options: Values,
}

/// 용지와 추가 설정을 검사하고 정리한다. 예전에 저장한 프린터도 쓰게 해상도는 따로 검사한다
pub fn check_settings(
    language: &dyn Language,
    dpi: u32,
    media: Option<MediaOptions>,
    options: Option<Values>,
) -> Result<PrintSettings, String> {
    let media = media.unwrap_or_default();
    language.capabilities().check_media(&media)?;
    Ok(PrintSettings {
        dpi,
        media,
        options: normalize(&language.options(), options.unwrap_or_default())?,
    })
}

impl PrintSettings {
    /// 저장할 모양. 정한 것이 없으면 없음
    pub fn into_saved(self) -> (Option<MediaOptions>, Option<Values>) {
        (
            Some(self.media).filter(|m| *m != MediaOptions::default()),
            Some(self.options).filter(|o| !o.is_empty()),
        )
    }
}

impl Capabilities {
    const MAX_GAP_MM: f64 = 25.4;

    pub fn check_dpi(&self, dpi: u32) -> Result<(), String> {
        if self.dpi.contains(&dpi) {
            return Ok(());
        }
        let choices: Vec<String> = self.dpi.iter().map(u32::to_string).collect();
        Err(format!(
            "{dpi}dpi는 지원하지 않습니다. {} 중에서 골라 주세요.",
            choices.join(", ")
        ))
    }

    /// 프린터가 못 하는 것을 조용히 빼고 인쇄하지 않게 한다
    pub fn check_media(&self, media: &MediaOptions) -> Result<(), String> {
        if media.kind.is_some_and(|k| !self.media_kinds.contains(&k)) {
            return Err("이 프린터는 고른 용지 종류를 설정할 수 없습니다.".into());
        }
        let separated = matches!(media.kind, Some(MediaKind::Gap | MediaKind::Mark));
        match media.gap_mm {
            Some(_) if !self.gap_length || !separated => {
                return Err("이 설정에서는 간격 길이를 쓰지 않습니다. 비워 주세요.".into());
            }
            Some(mm) if !(mm > 0.0 && mm <= Self::MAX_GAP_MM) => {
                return Err(format!(
                    "간격 길이는 0보다 크고 {}mm 이하여야 합니다.",
                    Self::MAX_GAP_MM
                ));
            }
            None if self.gap_length && separated => {
                return Err("간격이나 검은 표시의 길이(mm)를 입력해 주세요.".into());
            }
            _ => {}
        }
        check_range("농도", media.density, self.density)?;
        check_range("속도", media.speed, self.speed)
    }
}

fn check_range(label: &str, value: Option<u32>, range: Option<Range>) -> Result<(), String> {
    match (value, range) {
        (Some(_), None) => Err(format!("이 프린터는 {label}를 설정할 수 없습니다.")),
        (Some(v), Some(Range { min, max })) if !(min..=max).contains(&v) => {
            Err(format!("{label}는 {min}~{max} 사이로 입력해 주세요."))
        }
        _ => Ok(()),
    }
}

/// 한 장씩 명령으로 바꿔 보낸다. 응답을 기다리지 않는 언어의 `print`는 이것으로 충분하다
fn send_each(
    conn: &mut dyn Connection,
    jobs: &[PrintJob],
    encode: impl Fn(usize, &PrintJob) -> Vec<u8>,
) -> Result<(), String> {
    for (index, job) in jobs.iter().enumerate() {
        conn.write_all(&encode(index, job))
            .map_err(|e| send_message(&e, index + 1, jobs.len()))?;
    }
    Ok(())
}

pub fn send_message(e: &io::Error, page: usize, total: usize) -> String {
    let reason = if is_timeout(e) {
        "프린터가 데이터를 더 받지 않습니다".to_owned()
    } else {
        format!("연결이 끊겼습니다({e})")
    };
    format!(
        "{total}장 중 {page}번째 장을 보내다 실패했습니다: {reason}. \
         앞의 장은 이미 인쇄됐을 수 있으니 프린터를 확인해 주세요."
    )
}

/// 상태를 묻다가 난 오류
fn query_failed(e: &io::Error) -> PrinterStatus {
    PrinterStatus::offline(if is_timeout(e) {
        "연결은 됐지만 프린터가 상태 요청에 응답하지 않습니다.".into()
    } else {
        format!("프린터 상태를 읽다가 연결이 끊겼습니다: {e}")
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const CAPABILITIES: Capabilities = Capabilities {
        dpi: &[203],
        status: false,
        copies: true,
        media_kinds: &[MediaKind::Gap, MediaKind::Continuous],
        gap_length: true,
        density: Some(Range { min: 1, max: 5 }),
        speed: None,
        export_extension: None,
        experimental: true,
    };

    #[test]
    fn rejects_what_the_printer_cannot_do() {
        assert!(CAPABILITIES.check_dpi(203).is_ok());
        assert!(CAPABILITIES.check_dpi(300).unwrap_err().contains("203"));

        let media = MediaOptions::default();
        let gap = MediaOptions {
            kind: Some(MediaKind::Gap),
            gap_mm: Some(2.5),
            density: Some(5),
            speed: None,
        };
        for ok in [media.clone(), gap.clone()] {
            assert_eq!(CAPABILITIES.check_media(&ok), Ok(()));
        }
        let bad = [
            MediaOptions {
                kind: Some(MediaKind::Mark),
                ..gap.clone()
            },
            MediaOptions {
                kind: Some(MediaKind::Continuous),
                ..gap.clone()
            },
            MediaOptions {
                kind: None,
                ..gap.clone()
            },
            MediaOptions {
                gap_mm: None,
                ..gap.clone()
            },
            MediaOptions {
                gap_mm: Some(f64::NAN),
                ..gap.clone()
            },
            MediaOptions {
                density: Some(6),
                ..media.clone()
            },
            MediaOptions {
                speed: Some(3),
                ..media
            },
        ];
        for media in bad {
            assert!(CAPABILITIES.check_media(&media).is_err(), "{media:?}");
        }
    }
}

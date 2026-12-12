//! 프린터 공통 모양. 새 기종은 `PrinterDriver`를 구현하고 `driver_for`에 더한다.

pub mod profile;
mod zpl_tcp;

use serde::Serialize;

use crate::mono::MonoBitmap;
use profile::{DriverKind, PrinterProfile};

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrinterStatus {
    pub online: bool,
    pub ready: bool,
    pub paused: bool,
    pub paper_out: bool,
    pub ribbon_out: bool,
    pub head_open: bool,
    pub label_width_dots: Option<u32>,
    pub label_length_dots: Option<u32>,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PrintResult {
    /// 보낸 라벨 장수 (pages x copies)
    pub sent: u32,
}

/// 둘 다 끝날 때까지 막으므로 UI 스레드 밖에서 부른다
pub trait PrinterDriver {
    /// 연결이 안 되는 것도 정상 결과다 (`online: false`와 설명)
    fn status(&self) -> PrinterStatus;
    /// 각 비트맵을 `copies`장씩 인쇄한다
    fn print(&self, pages: &[MonoBitmap], copies: u32) -> Result<(), String>;
}

pub fn driver_for(profile: &PrinterProfile) -> Box<dyn PrinterDriver> {
    match profile.driver {
        DriverKind::ZplTcp => Box::new(zpl_tcp::ZplTcp::new(&profile.host, profile.port)),
    }
}

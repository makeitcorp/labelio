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
    /// 보낸 라벨 장수 (장마다 copies를 더한 값)
    pub sent: u32,
}

/// 같은 그림을 몇 장 찍을지
#[derive(Debug)]
pub struct PrintJob {
    pub bitmap: MonoBitmap,
    pub copies: u32,
}

/// 둘 다 끝날 때까지 막으므로 UI 스레드 밖에서 부른다
pub trait PrinterDriver {
    /// 연결이 안 되는 것도 정상 결과다 (`online: false`와 설명)
    fn status(&self) -> PrinterStatus;
    /// 순서대로, 장마다 정해진 장수만큼 인쇄한다
    fn print(&self, jobs: &[PrintJob]) -> Result<(), String>;
}

pub fn driver_for(profile: &PrinterProfile) -> Box<dyn PrinterDriver> {
    match profile.driver {
        DriverKind::ZplTcp => Box::new(zpl_tcp::ZplTcp::new(&profile.host, profile.port)),
    }
}

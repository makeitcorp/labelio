//! 등록한 프린터 한 대의 설정. 저장하는 일은 앱이 한다.

use serde::{Deserialize, Serialize};

use crate::{fields::Values, language::MediaOptions};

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

#[cfg(test)]
mod tests {
    use serde_json::{Value, json};

    use super::*;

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

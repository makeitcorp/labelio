//! 화면이 그릴 입력 칸의 정의와, 그 정의로 값을 검사하는 일

use serde::Serialize;
use serde_json::{Map, Value};

/// 칸의 키 -> 값. 숫자 칸은 정수, 나머지는 문자열
pub type Values = Map<String, Value>;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum FieldKind {
    Text,
    Number,
    Select,
    /// 사용자가 저장 위치 창에서 고른 경로
    File,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Choice {
    value: &'static str,
    label: &'static str,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FieldDef {
    pub key: &'static str,
    label: &'static str,
    pub kind: FieldKind,
    required: bool,
    default: Option<Value>,
    placeholder: Option<&'static str>,
    min: Option<i64>,
    max: Option<i64>,
    choices: Vec<Choice>,
}

impl FieldDef {
    fn new(key: &'static str, label: &'static str, kind: FieldKind) -> Self {
        Self {
            key,
            label,
            kind,
            required: false,
            default: None,
            placeholder: None,
            min: None,
            max: None,
            choices: Vec::new(),
        }
    }

    pub fn text(key: &'static str, label: &'static str) -> Self {
        Self::new(key, label, FieldKind::Text)
    }

    pub fn number(key: &'static str, label: &'static str, min: i64, max: i64) -> Self {
        Self {
            min: Some(min),
            max: Some(max),
            ..Self::new(key, label, FieldKind::Number)
        }
    }

    pub fn select(
        key: &'static str,
        label: &'static str,
        choices: &[(&'static str, &'static str)],
    ) -> Self {
        Self {
            choices: choices
                .iter()
                .map(|(value, label)| Choice { value, label })
                .collect(),
            ..Self::new(key, label, FieldKind::Select)
        }
    }

    pub fn file(key: &'static str, label: &'static str) -> Self {
        Self::new(key, label, FieldKind::File)
    }

    pub fn required(mut self) -> Self {
        self.required = true;
        self
    }

    pub fn default(mut self, value: impl Into<Value>) -> Self {
        self.default = Some(value.into());
        self
    }

    pub fn placeholder(mut self, text: &'static str) -> Self {
        self.placeholder = Some(text);
        self
    }

    fn check(&self, value: Value) -> Result<Value, String> {
        let label = self.label;
        match (self.kind, value) {
            (FieldKind::Number, value) => {
                let (min, max) = (self.min.unwrap_or(0), self.max.unwrap_or(i64::MAX));
                value
                    .as_i64()
                    .filter(|n| (min..=max).contains(n))
                    .map(Value::from)
                    .ok_or_else(|| format!("{label}: {min}~{max} 사이의 숫자로 입력해 주세요."))
            }
            (FieldKind::Select, Value::String(value)) => {
                if self.choices.iter().any(|c| c.value == value) {
                    Ok(value.into())
                } else {
                    Err(format!("{label}: 고를 수 없는 값입니다 ({value})."))
                }
            }
            (FieldKind::Text | FieldKind::File, Value::String(value)) => Ok(value.into()),
            _ => Err(format!("{label}: 값의 형식이 맞지 않습니다.")),
        }
    }
}

/// 빈 칸은 기본값으로 채우고, 필수·범위·모르는 키를 검사한다
pub fn normalize(fields: &[FieldDef], mut values: Values) -> Result<Values, String> {
    let mut out = Values::new();
    for field in fields {
        let value = match values.remove(field.key) {
            // 파일 이름은 앞뒤 공백도 이름의 일부다
            Some(Value::String(s)) if field.kind != FieldKind::File => Some(s.trim().to_owned())
                .filter(|s| !s.is_empty())
                .map(Value::from),
            Some(Value::String(s)) if s.is_empty() => None,
            Some(Value::Null) | None => None,
            value => value,
        };
        match value.or_else(|| field.default.clone()) {
            Some(value) => {
                out.insert(field.key.into(), field.check(value)?);
            }
            None if field.required => {
                return Err(format!("{}: 값을 입력해 주세요.", field.label));
            }
            None => {}
        }
    }
    match values.keys().next() {
        Some(key) => Err(format!("알 수 없는 설정입니다: {key}")),
        None => Ok(out),
    }
}

pub fn text<'a>(values: &'a Values, key: &str) -> Option<&'a str> {
    values.get(key)?.as_str()
}

pub fn number(values: &Values, key: &str) -> Option<i64> {
    values.get(key)?.as_i64()
}

#[cfg(test)]
mod tests {
    use serde_json::json;

    use super::*;

    fn fields() -> Vec<FieldDef> {
        vec![
            FieldDef::text("host", "주소").required(),
            FieldDef::number("port", "포트", 1, 65535).default(9100),
            FieldDef::select("way", "방향", &[("0", "앞"), ("1", "뒤")]),
        ]
    }

    fn check(value: Value) -> Result<Value, String> {
        let Value::Object(values) = value else {
            unreachable!()
        };
        normalize(&fields(), values).map(Value::Object)
    }

    #[test]
    fn fills_defaults_and_trims() {
        assert_eq!(
            check(json!({ "host": " a ", "way": null })).unwrap(),
            json!({ "host": "a", "port": 9100 })
        );
        assert_eq!(
            check(json!({ "host": "a", "port": 1, "way": "1" })).unwrap(),
            json!({ "host": "a", "port": 1, "way": "1" })
        );
    }

    #[test]
    fn rejects_bad_values() {
        for (bad, word) in [
            (json!({}), "주소"),
            (json!({ "host": "  " }), "주소"),
            (json!({ "host": 3 }), "주소"),
            (json!({ "host": "a", "port": 0 }), "포트"),
            (json!({ "host": "a", "port": "x" }), "포트"),
            (json!({ "host": "a", "way": "2" }), "방향"),
            (json!({ "host": "a", "typo": 1 }), "typo"),
        ] {
            let error = check(bad).unwrap_err();
            assert!(error.contains(word), "{error}");
        }
    }
}

//! 쓸 수 있는 언어와 연결의 목록. 새 기종은 여기에 한 줄 더한다.

use serde::Serialize;

use super::{
    fields::{FieldDef, FieldKind, normalize, text},
    language::{Capabilities, Language, tspl::Tspl, zpl::Zpl},
    profile::PrinterProfile,
    transport::{TransportKind, file::ToFile, tcp::Tcp},
};

pub struct Registry {
    languages: Vec<Box<dyn Language>>,
    transports: Vec<Box<dyn TransportKind>>,
}

impl Default for Registry {
    fn default() -> Self {
        Self {
            languages: vec![Box::new(Zpl), Box::new(Tspl)],
            transports: vec![Box::new(Tcp), Box::new(ToFile)],
        }
    }
}

#[derive(Debug, Serialize)]
pub struct DriverList {
    languages: Vec<LanguageInfo>,
    transports: Vec<TransportInfo>,
}

#[derive(Debug, Serialize)]
struct LanguageInfo {
    id: &'static str,
    name: &'static str,
    capabilities: Capabilities,
    options: Vec<FieldDef>,
}

#[derive(Debug, Serialize)]
struct TransportInfo {
    id: &'static str,
    name: &'static str,
    bidirectional: bool,
    fields: Vec<FieldDef>,
}

impl Registry {
    pub fn describe(&self) -> DriverList {
        DriverList {
            languages: self
                .languages
                .iter()
                .map(|l| LanguageInfo {
                    id: l.id(),
                    name: l.name(),
                    capabilities: l.capabilities(),
                    options: l.options(),
                })
                .collect(),
            transports: self
                .transports
                .iter()
                .map(|t| TransportInfo {
                    id: t.id(),
                    name: t.name(),
                    bidirectional: t.bidirectional(),
                    fields: t.fields(),
                })
                .collect(),
        }
    }

    pub fn language(&self, id: &str) -> Result<&dyn Language, String> {
        self.languages
            .iter()
            .find(|l| l.id() == id)
            .map(AsRef::as_ref)
            .ok_or_else(|| format!("이 버전에서 지원하지 않는 프린터 언어입니다: {id}"))
    }

    pub fn transport(&self, id: &str) -> Result<&dyn TransportKind, String> {
        self.transports
            .iter()
            .find(|t| t.id() == id)
            .map(AsRef::as_ref)
            .ok_or_else(|| format!("이 버전에서 지원하지 않는 연결 방식입니다: {id}"))
    }

    /// 저장하기 전에 언어와 연결이 정한 대로 검사하고 빈 칸을 정리한다
    pub fn check(&self, mut profile: PrinterProfile) -> Result<PrinterProfile, String> {
        profile.name = profile.name.trim().to_owned();
        if profile.name.is_empty() {
            return Err("프린터 이름을 입력해 주세요.".into());
        }
        let language = self.language(&profile.language)?;
        let transport = self.transport(&profile.transport.kind)?;
        let capabilities = language.capabilities();
        capabilities.check_dpi(profile.dpi)?;
        capabilities.check_media(&profile.media.clone().unwrap_or_default())?;
        profile.media = profile.media.filter(|m| *m != Default::default());
        profile.transport.values = normalize(&transport.fields(), profile.transport.values)?;
        transport.create(&profile.transport.values)?;
        let options = normalize(&language.options(), profile.options.unwrap_or_default())?;
        profile.options = Some(options).filter(|o| !o.is_empty());
        Ok(profile)
    }

    /// 프로필이 쓸 파일 경로. 화면이 보낸 경로를 그대로 믿지 않으려고 따로 꺼낸다
    pub fn output_files<'a>(&self, profile: &'a PrinterProfile) -> Result<Vec<&'a str>, String> {
        let fields = self.transport(&profile.transport.kind)?.fields();
        Ok(fields
            .iter()
            .filter(|f| f.kind == FieldKind::File)
            .filter_map(|f| text(&profile.transport.values, f.key))
            .collect())
    }

    #[cfg(test)]
    pub fn with(
        language: impl Language + 'static,
        transport: impl TransportKind + 'static,
    ) -> Self {
        let mut registry = Self::default();
        registry.languages.push(Box::new(language));
        registry.transports.push(Box::new(transport));
        registry
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use serde_json::{Value, json};

    use super::*;

    fn profile(value: Value) -> PrinterProfile {
        serde_json::from_value(value).unwrap()
    }

    #[test]
    fn describe_matches_frontend_contract() {
        let list = serde_json::to_value(Registry::default().describe()).unwrap();
        assert_eq!(
            list["languages"][0],
            json!({
                "id": "zpl",
                "name": "ZPL (지브라 계열)",
                "capabilities": {
                    "dpi": [203, 300, 600], "status": true, "copies": true,
                    "mediaKinds": ["gap", "mark", "continuous"], "gapLength": false,
                    "density": { "min": 0, "max": 30 }, "speed": { "min": 1, "max": 14 },
                    "exportExtension": "zpl", "experimental": false
                },
                "options": []
            })
        );
        let tspl = &list["languages"][1];
        assert_eq!(tspl["id"], "tspl");
        assert_eq!(tspl["capabilities"]["experimental"], true);
        assert_eq!(tspl["options"][0]["kind"], "select");
        assert_eq!(tspl["options"][0]["choices"][1]["value"], "1");

        let tcp = &list["transports"][0];
        assert_eq!(tcp["bidirectional"], true);
        assert_eq!(
            tcp["fields"],
            json!([
                { "key": "host", "label": "주소", "kind": "text", "required": true,
                  "default": null, "placeholder": "192.0.2.10",
                  "min": null, "max": null, "choices": [] },
                { "key": "port", "label": "포트", "kind": "number", "required": true,
                  "default": 9100, "placeholder": null,
                  "min": 1, "max": 65535, "choices": [] }
            ])
        );
        let file = &list["transports"][1];
        assert_eq!(
            (&file["id"], &file["bidirectional"]),
            (&json!("file"), &json!(false))
        );
        assert_eq!(file["fields"][0]["kind"], "file");
    }

    /// 새로 등록한 언어·연결이 화면과 어긋나지 않는지 전부 훑는다
    #[test]
    fn every_driver_is_consistent() {
        let registry = Registry::default();
        let ids: HashSet<_> = registry.languages.iter().map(|l| l.id()).collect();
        assert_eq!(ids.len(), registry.languages.len());
        let ids: HashSet<_> = registry.transports.iter().map(|t| t.id()).collect();
        assert_eq!(ids.len(), registry.transports.len());

        for language in &registry.languages {
            let capabilities = language.capabilities();
            assert!(!capabilities.dpi.is_empty());
            let settings = super::super::language::PrintSettings {
                dpi: capabilities.dpi[0],
                ..Default::default()
            };
            let encoded = language.encode(&[super::super::tests::job(8, 1, &[1], 1)], &settings);
            assert_eq!(
                encoded.is_some(),
                capabilities.export_extension.is_some(),
                "{}",
                language.id()
            );
        }
        for transport in &registry.transports {
            // 프로필에서 kind는 연결 방식 자신의 자리다
            assert!(transport.fields().iter().all(|f| f.key != "kind"));
        }
    }

    #[test]
    fn check_cleans_and_rejects() {
        let registry = Registry::default();
        let good = json!({
            "id": "", "name": " 이름 ", "language": "tspl", "dpi": 203,
            "transport": { "kind": "tcp", "host": " 192.0.2.10 " },
            "media": { "kind": null }, "options": {}
        });
        let checked = registry.check(profile(good.clone())).unwrap();
        assert_eq!(
            serde_json::to_value(checked).unwrap(),
            json!({
                "id": "", "name": "이름", "language": "tspl", "dpi": 203,
                "transport": { "kind": "tcp", "host": "192.0.2.10", "port": 9100 }
            })
        );

        for (key, value) in [
            ("name", json!("  ")),
            ("language", json!("없음")),
            ("dpi", json!(1)),
            ("transport", json!({ "kind": "없음" })),
            ("transport", json!({ "kind": "tcp", "host": "" })),
            ("transport", json!({ "kind": "tcp", "host": "http://a" })),
            (
                "transport",
                json!({ "kind": "tcp", "host": "a", "port": 0 }),
            ),
            (
                "transport",
                json!({ "kind": "tcp", "host": "a", "path": "/x" }),
            ),
            ("media", json!({ "density": 99 })),
            ("options", json!({ "direction": "2" })),
        ] {
            let mut bad = good.clone();
            bad[key] = value;
            assert!(registry.check(profile(bad.clone())).is_err(), "{bad}");
        }
    }

    #[test]
    fn finds_output_files() {
        let registry = Registry::default();
        let mut value = json!({
            "id": "", "name": "이름", "language": "zpl", "dpi": 203,
            "transport": { "kind": "file", "path": "/tmp/a.zpl" }
        });
        assert_eq!(
            registry.output_files(&profile(value.clone())).unwrap(),
            ["/tmp/a.zpl"]
        );
        value["transport"] = json!({ "kind": "tcp", "host": "a" });
        assert!(registry.output_files(&profile(value)).unwrap().is_empty());
    }
}

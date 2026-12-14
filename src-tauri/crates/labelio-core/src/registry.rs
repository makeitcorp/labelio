//! 쓸 수 있는 언어와 연결의 목록. 연결은 실행 환경마다 달라 만들 때 받는다.

use serde::Serialize;

use crate::{
    fields::{FieldDef, FieldKind, normalize, text},
    language::{Capabilities, Language, check_settings},
    profile::PrinterProfile,
    transport::TransportKind,
};

pub struct Registry {
    languages: Vec<Box<dyn Language>>,
    transports: Vec<Box<dyn TransportKind>>,
}

#[derive(Debug, Serialize)]
pub struct DriverList {
    languages: Vec<LanguageInfo>,
    transports: Vec<TransportInfo>,
}

#[derive(Debug, Serialize)]
pub struct LanguageInfo {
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

pub fn describe_languages(languages: &[Box<dyn Language>]) -> Vec<LanguageInfo> {
    languages
        .iter()
        .map(|l| LanguageInfo {
            id: l.id(),
            name: l.name(),
            capabilities: l.capabilities(),
            options: l.options(),
        })
        .collect()
}

pub fn find_language<'a>(
    languages: &'a [Box<dyn Language>],
    id: &str,
) -> Result<&'a dyn Language, String> {
    languages
        .iter()
        .find(|l| l.id() == id)
        .map(AsRef::as_ref)
        .ok_or_else(|| format!("이 버전에서 지원하지 않는 프린터 언어입니다: {id}"))
}

impl Registry {
    pub fn new(languages: Vec<Box<dyn Language>>, transports: Vec<Box<dyn TransportKind>>) -> Self {
        Self {
            languages,
            transports,
        }
    }

    pub fn describe(&self) -> DriverList {
        DriverList {
            languages: describe_languages(&self.languages),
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
        find_language(&self.languages, id)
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
        language.capabilities().check_dpi(profile.dpi)?;
        (profile.media, profile.options) =
            check_settings(language, profile.dpi, profile.media, profile.options)?.into_saved();
        profile.transport.values = normalize(&transport.fields(), profile.transport.values)?;
        transport.create(&profile.transport.values)?;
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
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use serde_json::json;

    use super::*;
    use crate::{language, printer::tests::job};

    #[test]
    fn describe_matches_frontend_contract() {
        let list = serde_json::to_value(Registry::new(language::builtin(), Vec::new()).describe())
            .unwrap();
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
                "options": [
                    { "key": "offsetX", "label": "좌우 보정 (도트, +는 오른쪽)", "kind": "number",
                      "required": false, "default": null, "placeholder": "0",
                      "min": -80, "max": 80, "choices": [] },
                    { "key": "offsetY", "label": "상하 보정 (도트, +는 아래)", "kind": "number",
                      "required": false, "default": null, "placeholder": "0",
                      "min": -80, "max": 80, "choices": [] }
                ]
            })
        );
        let tspl = &list["languages"][1];
        assert_eq!(tspl["id"], "tspl");
        assert_eq!(tspl["capabilities"]["experimental"], true);
        assert_eq!(tspl["options"][0]["kind"], "select");
        assert_eq!(tspl["options"][0]["choices"][1]["value"], "1");
    }

    /// 새로 등록한 언어가 화면과 어긋나지 않는지 전부 훑는다
    #[test]
    fn every_language_is_consistent() {
        let languages = language::builtin();
        let ids: HashSet<_> = languages.iter().map(|l| l.id()).collect();
        assert_eq!(ids.len(), languages.len());

        for language in &languages {
            let capabilities = language.capabilities();
            assert!(!capabilities.dpi.is_empty());
            let settings = language::PrintSettings {
                dpi: capabilities.dpi[0],
                ..Default::default()
            };
            let encoded = language.encode(&[job(8, 1, &[1], 1)], &settings);
            assert_eq!(
                encoded.is_some(),
                capabilities.export_extension.is_some(),
                "{}",
                language.id()
            );
        }
    }
}

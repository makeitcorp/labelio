//! 이 컴퓨터에서 쓰는 프린터: 소켓과 파일 연결, 등록한 프린터 저장.
//! 언어와 그 밖의 공통 부분은 `labelio-core`에 있다.

pub mod discover;
pub mod store;
mod transport;

use labelio_core::{language, registry::Registry};

pub fn registry() -> Registry {
    Registry::new(language::builtin(), transport::builtin())
}

#[cfg(test)]
mod tests {
    use std::{collections::HashSet, sync::Arc};

    use labelio_core::{
        mono::MonoBitmap,
        printer::{PrintJob, Printer},
        profile::PrinterProfile,
    };
    use serde_json::{Value, json};

    use super::*;

    fn profile(value: Value) -> PrinterProfile {
        serde_json::from_value(value).unwrap()
    }

    fn to_file(path: &str) -> PrinterProfile {
        profile(json!({
            "id": "x", "name": "이름", "language": "zpl", "dpi": 203,
            "transport": { "kind": "file", "path": path }
        }))
    }

    fn jobs() -> [PrintJob; 1] {
        let bitmap = MonoBitmap {
            width: 8,
            height: 1,
            data: vec![0xF0],
        };
        [PrintJob {
            bitmap: Arc::new(bitmap),
            copies: 2,
        }]
    }

    #[test]
    fn transports_match_frontend_contract() {
        let list = serde_json::to_value(registry().describe()).unwrap();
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

    #[test]
    fn every_transport_is_consistent() {
        let transports = transport::builtin();
        let ids: HashSet<_> = transports.iter().map(|t| t.id()).collect();
        assert_eq!(ids.len(), transports.len());
        for transport in &transports {
            // 프로필에서 kind는 연결 방식 자신의 자리다
            assert!(transport.fields().iter().all(|f| f.key != "kind"));
        }
    }

    #[test]
    fn check_cleans_and_rejects() {
        let registry = registry();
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
        let registry = registry();
        let mut profile = to_file("/tmp/a.zpl");
        assert_eq!(registry.output_files(&profile).unwrap(), ["/tmp/a.zpl"]);
        profile.transport.kind = "tcp".into();
        assert!(registry.output_files(&profile).unwrap().is_empty());
    }

    #[test]
    fn file_has_no_status_and_reports_bad_path() {
        let registry = registry();
        let printer = Printer::new(&registry, to_file("/없는 폴더/a.zpl")).unwrap();
        assert!(printer.status().is_err());
        assert!(printer.print(&jobs()).is_err());
    }

    #[test]
    fn prints_to_a_file() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("label.zpl");
        std::fs::write(&path, vec![b'x'; 1000]).unwrap();
        let registry = registry();
        let printer = Printer::new(&registry, to_file(path.to_str().unwrap())).unwrap();
        printer.print(&jobs()).unwrap();
        let (bytes, extension) = printer.export(&jobs()).unwrap();
        assert_eq!(extension, "zpl");
        assert_eq!(std::fs::read(&path).unwrap(), bytes);
    }
}

//! 시스템 글꼴 패밀리 이름

pub fn list_families() -> Vec<String> {
    let mut db = fontdb::Database::new();
    db.load_system_fonts();
    // 첫 이름이 영문 이름이다. 같은 글꼴이 한글 이름으로 또 나오지 않게 하나만 쓴다
    tidy(
        db.faces()
            .filter_map(|face| face.families.first().map(|(name, _)| name.clone())),
    )
}

fn tidy(names: impl Iterator<Item = String>) -> Vec<String> {
    let mut names: Vec<String> = names
        .map(|name| name.trim().to_owned())
        // macOS는 화면용 내부 글꼴 이름을 점으로 시작한다. 웹뷰에서 이름으로 고를 수 없다
        .filter(|name| !name.is_empty() && !name.starts_with('.'))
        .collect();
    names.sort_by_cached_key(|name| (name.to_lowercase(), name.clone()));
    names.dedup();
    names
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sorts_dedups_and_hides_internal_fonts() {
        let names = ["beta", "Alpha", ".Hidden", "", "Beta", "Alpha", "가나"];
        assert_eq!(
            tidy(names.into_iter().map(String::from)),
            ["Alpha", "Beta", "beta", "가나"]
        );
    }

    #[test]
    fn system_fonts_load() {
        // 글꼴이 하나도 없는 CI 이미지도 있어 개수는 보지 않는다
        let names = list_families();
        assert!(names.iter().all(|name| !name.starts_with('.')));
    }
}

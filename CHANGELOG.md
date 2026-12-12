# Changelog

이 프로젝트의 눈에 띄는 변경을 기록합니다.
형식은 [Keep a Changelog](https://keepachangelog.com/ko/1.1.0/)를, 버전은 [Semantic Versioning](https://semver.org/lang/ko/)을 따릅니다.

## [Unreleased]

### Added

- Tauri 2 + React + TypeScript 프로젝트 뼈대
- 편집 캔버스: 글자, QR, 선, 사각형, 그림 배치. 선택·이동·크기조절, 스냅 안내선, 확대/축소, 글자 제자리 편집
- 캔버스 이동 제한: 라벨이 보이는 영역 밖으로 나가지 않는다
- 속성·레이어 패널, 라벨 크기 프리셋과 직접 입력, 실행 취소, 단축키
- 1비트 인쇄 미리보기 (임계값, 디더링), PNG·ZPL 저장
- ZPL 프린터(TCP) 등록, 상태 조회, 인쇄. `{{변수}}`와 값 목록·번호 범위로 여러 장 인쇄
- 양식 저장·열기 (`.labelio.json`)
- MIT 라이선스, README, 기여 안내, 보안 정책, 이슈·PR 양식
- 검증 워크플로 (형식 검사, clippy, 화면 빌드)

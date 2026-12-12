[English](CONTRIBUTING.md) | 한국어

# 기여 안내

관심 가져 주셔서 고맙습니다. 이슈와 PR은 한국어와 영어 어느 쪽으로 써도 됩니다.

## 시작하기 전에

- 버그나 작은 수정은 바로 PR을 보내도 됩니다.
- 기능 추가나 큰 변경은 먼저 이슈로 이야기해 주세요. 시간을 들이기 전에 방향을 맞추기 위해서입니다.
- 새 프린터는 「프린터 지원」 이슈 양식을 써 주세요. 기종, 해상도, 연결 방식이 필요합니다.

## 개발 환경

필요한 것:

- [Rust](https://www.rust-lang.org/tools/install) (stable)
- [Node.js](https://nodejs.org/) 22(22.12 이상) 또는 24
- 운영체제별 Tauri 준비물: <https://tauri.app/start/prerequisites/>

프로젝트 폴더에서 앱을 실행합니다.

```bash
npm install
npm run tauri dev
```

서명이 필요한 업데이트 파일 없이 설치 파일을 빌드합니다.

```bash
npm run tauri build -- --config '{"bundle":{"createUpdaterArtifacts":false}}'
```

웹판을 빌드하려면 WebAssembly 도구가 필요합니다. 데스크톱 앱만 고친다면 필요 없습니다.

```bash
rustup target add wasm32-unknown-unknown
npm run build:wasm -- --install
npm run build:web
```

프린터가 없어도 됩니다. 시험할 때는 `127.0.0.1`의 가짜 프린터를 쓰거나, 파일에 쓰는 프린터를 등록하세요.

## PR 보내기 전 확인

```bash
npm test
npm run build                                              # 타입 검사와 화면 빌드
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## 프린터 추가하기

모든 라벨프린터를 지원하는 것이 이 프로젝트의 목표라서 새 프린터를 크게 환영합니다. 프린터는 **언어**(라벨 그림을 명령으로 바꾸는 방법)와 **연결 방식**(바이트를 보내는 방법)을 합친 것입니다. 보통은 새 파일 하나와 등록 한 줄이면 됩니다.

무엇을 만들고 어떻게 시험하는지는 [프린터 추가하기](docs/adding-a-printer.ko.md)에 있습니다. 실제로 인쇄해 본 사람이 없다면 실물 시험 전(experimental)으로 표시해 주세요.

## 브랜치

- 기본 브랜치는 `develop`입니다. `feature/짧은-이름` 브랜치를 만들어 `develop`으로 PR을 보내 주세요.
- `main`은 릴리스 전용입니다.

## 지켜 주세요

- **실제 데이터를 커밋하지 않습니다.** 프린터 IP 주소, 기기 이름, 시리얼 번호, 회사나 고객의 라벨 양식, 비밀값이 모두 해당합니다. `192.0.2.10` 같은 예시용 주소와 지어낸 데이터를 쓰세요.
- **미리보기와 인쇄가 같아야 합니다.** 인쇄 결과는 앱이 그린 비트맵에서만 나옵니다. 프린터에 든 글꼴이나 프린터의 QR, 바코드 명령을 쓰는 코드는 받지 않습니다.
- **사용자가 요청할 때만 인쇄합니다.** 라벨은 돈이 드는 소모품입니다. 저절로 시험 인쇄를 보내는 코드나 테스트를 넣지 마세요.
- 인쇄에 영향을 주는 변경은 시험한 프린터 기종과 라벨 크기를 PR에 적어 주세요. 실제 프린터로 시험하지 못했다면 그렇다고 적어 주세요.
- 사용자가 알아챌 변경은 `CHANGELOG.md`의 `Unreleased`에 영어로 한 줄 추가해 주세요.
- 앱 화면은 한국어입니다. 한국어를 쓰지 않는다면 영어로 적고 PR에 알려 주세요. 문구는 함께 다듬겠습니다.
- README, CONTRIBUTING, SECURITY를 고칠 때는 영어판과 한국어판을 같이 고쳐 주세요. 한쪽만 쓸 수 있다면 PR에 알려 주세요.

## 라이선스

보내 주신 기여는 이 프로젝트의 [MIT 라이선스](LICENSE)로 배포됩니다. 다른 프로젝트의 코드를 가져올 때는 라이선스가 맞는지 확인하고 원래 저작권 표시를 남겨 주세요.

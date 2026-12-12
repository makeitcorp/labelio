# 라벨리오 (labelio)

라벨프린터용 라벨을 캔버스에서 편집하고 그대로 인쇄하는 데스크톱 앱입니다.

A small desktop label editor: lay out text, QR codes and lines on a canvas and print exactly what you see. Built with Tauri (Rust) and React. Early stage - see the status below.

> **상태: 개발 초기.** 편집기와 ZPL 출력의 첫 구현이 들어갔지만 실제 프린터 시험은 아직입니다. 정식 릴리스 전이라 파일 형식과 동작이 바뀔 수 있습니다.

## 왜 만드나

- 라벨 한 장 뽑자고 제조사 전용 프로그램이나 드라이버를 깔고 싶지 않다.
- 화면에서 본 것과 인쇄된 것이 달라서 라벨을 여러 장 버리는 일이 잦다. 프린터 내장 글꼴은 실제 폭을 알 수 없어서 미리보기와 어긋난다.

그래서 라벨 전체를 앱에서 1비트 비트맵으로 그려 프린터에 보냅니다. 미리보기는 그 비트맵을 그대로 보여 주므로 화면과 인쇄가 도트 단위로 같습니다.

## 계획

| 기능 | 상태 |
|---|---|
| 캔버스 편집기 (글자, QR, 선, 이미지 배치) | 첫 구현 |
| 라벨 크기·해상도(dpi) 설정 | 첫 구현 |
| 비트맵 미리보기 (미리보기 = 인쇄) | 첫 구현 |
| Zebra ZPL 프린터 출력 (TCP 9100, `^GFA`) | 구현, 실기 시험 전 |
| Niimbot 프린터 출력 (블루투스 LE) | 예정 |
| 양식 저장·불러오기, 값만 바꿔 여러 장 인쇄 | 첫 구현 |

시험에 쓰는 기기는 Zebra ZT410(200dpi)과 Niimbot B21S·D110입니다. 다른 기종은 가지고 있지 않아 직접 확인하지 못합니다.

## 개발 환경

필요한 것:

- [Rust](https://www.rust-lang.org/tools/install) (stable)
- [Node.js](https://nodejs.org/) 20 이상
- 운영체제별 Tauri 준비물: <https://tauri.app/start/prerequisites/>

```bash
npm install
npm run tauri dev      # 개발 실행
npm run tauri build    # 배포용 빌드
```

지금까지 macOS에서만 실행해 봤습니다. Windows와 Linux는 확인하지 않았습니다.

## 구조

| 위치 | 내용 |
|---|---|
| `src/` | 화면 (React + TypeScript) |
| `src-tauri/src/` | Rust 쪽: 렌더링, 프린터 전송 |
| `src-tauri/tauri.conf.json` | 창·번들 설정 |

## 기여

버그 제보와 프린터 지원 요청을 환영합니다. 시작하기 전에 [CONTRIBUTING.md](CONTRIBUTING.md)를 읽어 주세요. 보안 문제는 공개 이슈 대신 [SECURITY.md](SECURITY.md)의 방법으로 알려 주세요.

## 라이선스

[MIT](LICENSE)

Zebra, ZPL, Niimbot은 각 회사의 상표입니다. 이 프로젝트는 해당 회사들과 관계가 없습니다.

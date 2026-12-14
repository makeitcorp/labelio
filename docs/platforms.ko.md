[English](platforms.md) | 한국어

# 플랫폼

편집 화면은 자기가 어디서 돌아가는지 모릅니다. 파일, 프린터, 글꼴, 업데이트처럼 바깥에 기대는 일은 모두 인터페이스 하나를 거칩니다. `src/platform/types.ts`의 `Platform`입니다.

## 지금 상태

| 플랫폼 | 파일 | 상태 |
|---|---|---|
| 데스크톱 앱 (Tauri) | `src/platform/tauri.ts` | 완전함. 사용자가 설치하는 앱 |
| 웹 브라우저 | `src/platform/web/` | 동작하지만 배포하지 않음. 프린터 연결은 실물로 시험하지 않음 |
| 모바일 | 없음 | 시작하지 않음 |
| 메모리 | `src/platform/memory.ts` | 테스트용 |

브라우저에서는 Web Bluetooth, Web Serial, WebUSB로 프린터에 연결하거나 명령을 파일로 내려받습니다. 님봇은 niimbluelib 라이브러리를 씁니다. 데스크톱 앱도 같은 라이브러리를 쓰고 블루투스 연결만 Rust(`src-tauri/src/ble.rs`)를 거치므로, 저장한 님봇 프린터는 기기 선택 창 없이 다시 붙습니다. 표 파일은 읽을 때 메모리를 많이 써서 10MB(터치 기기는 5MB)까지 열 수 있습니다. 데스크톱 앱은 50MB까지입니다. 깔린 글꼴 목록은 없고, 네트워크 프린터에는 연결할 수 없습니다.

## 할 수 있는 일 (capabilities)

플랫폼은 할 수 있는 일을 `capabilities`로 스스로 밝힙니다. 값이 `false`면 화면은 버튼을 숨기거나 짧은 설명을 보여 줍니다.

| 항목 | `false`일 때 |
|---|---|
| `monoPreview` | 미리보기 자리에 설명이 나옴. PNG는 흑백으로 바꾸기 전 그림으로 저장 |
| `printers` | 위 막대의 프린터 선택과 인쇄 버튼을 숨김 |
| `commandFiles` | 명령 파일 저장 버튼을 숨김 |
| `tableFiles` | 표 파일 열기 버튼을 숨김 |
| `systemFonts` | 글꼴 목록에 기본 글꼴만 있다고 알림 |
| `updater` | 업데이트 확인 메뉴를 숨김 |
| `nativeFileDialogs` | 「다른 이름으로 저장」을 숨기고, 저장할 때마다 내려받음 |

지켜야 할 규칙은 두 가지입니다.

- `@tauri-apps/*`는 `src/platform/tauri*.ts`에서만 불러옵니다. 테스트가 검사합니다.
- 화면에서 어떤 플랫폼인지 묻지 않습니다. `platform.capabilities`를 쓰고, 맞는 항목이 없으면 새로 만듭니다.

## 플랫폼 추가하기

1. `src/platform/<이름>.ts`를 만들고 `Platform`을 구현합니다. 예는 `src/platform/web/index.ts`입니다.
2. 할 수 있는 일을 사실대로 적습니다. `false`인 일의 메서드는 사용자가 읽을 한국어 오류를 던져야 합니다.
3. `src/platform/index.ts`에서 고르게 합니다. 어디서 돌아가는지 보는 파일은 이것 하나뿐입니다.
4. `src/platform/platform.test.ts`처럼 테스트를 더합니다.

`onCloseRequest`는 창이나 탭을 닫을 때 저장하지 않은 내용을 지킵니다. 데스크톱 앱은 저장할지 묻는 창을 직접 띄웁니다. 브라우저에서는 브라우저가 띄우는 기본 경고만 쓸 수 있습니다.

파일 창을 취소하는 것은 오류가 아닙니다. `types.ts`에 적힌 대로 `null`이나 `false`를 돌려주세요.

흑백 변환과 프린터 명령을 TypeScript로 다시 짜지 마세요. 모든 플랫폼에서 결과가 똑같아야 하므로, 브라우저도 같은 Rust 코드를 WebAssembly로 빌드해 씁니다.

## 웹용 빌드

```bash
rustup target add wasm32-unknown-unknown
npm run build:wasm -- --install   # 처음 한 번만
npm run build:web
```

결과는 `dist/web`에 생기고 Tauri 코드가 들어가지 않습니다. 파일로 바로 열지 말고 웹 서버로 여세요.

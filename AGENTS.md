# 라벨리오 (labelio)

라벨프린터용 라벨 편집기. 캔버스에 요소를 배치하고 그대로 인쇄하는 데스크톱 앱. MIT, **공개 저장소**.

- 스택: Tauri 2 (Rust) + React 19 + TypeScript + Vite, UI는 shadcn(Base UI) + Tailwind 4, 캔버스는 Konva
- 식별자: `team.makeit.labelio`
- 목표: 모든 라벨프린터 지원. 프린터 = 언어 x 연결 x 설정. 지금은 ZPL·TSPL(실물 시험 전) x TCP·파일

## 구조

| 위치 | 내용 |
|---|---|
| `src/model/` | 양식 타입, 기본값·프리셋, 단위 변환(도트·mm), 변수 채우기 |
| `src/store/doc-store.ts` | 문서·선택·실행 취소 (zustand) |
| `src/ipc/commands.ts` | 화면 → Rust 명령 계약. 바꾸면 `src-tauri/src/commands.rs`도 같이 |
| `src/editor/` | 편집 캔버스, `renderDocToPng`(인쇄용 그림), `elementBounds` |
| `src/panels/` | 위 막대, 도구, 속성·레이어 |
| `src/preview/`, `src/print/`, `src/file/` | 1비트 미리보기, 프린터 선택·인쇄, 저장·열기 |
| `src/hooks/` | `useConfirm`, 전역 단축키 |
| `src-tauri/src/mono.rs` | PNG → 1비트. 미리보기·ZPL·인쇄가 이 함수 하나를 쓴다 |
| `src-tauri/src/printer/` | 프린터 계층. `mod.rs`의 `Printer`가 언어·연결·프로필을 묶고 `commands.rs`는 이것만 쓴다 |
| `src-tauri/src/printer/language/` | 1비트 그림 → 명령, 상태 조회 (`zpl`, `tspl`) |
| `src-tauri/src/printer/transport/` | 바이트를 주고받는 길 (`tcp`, `file`, 테스트용 `memory`) |
| `src-tauri/src/printer/registry.rs` | 언어·연결 등록부. 화면은 여기서 받은 능력과 칸 정의로 폼을 그린다 |
| `src/print/profile.ts`, `printer-store.ts` | 프로필과 폼 변환, 위 막대와 미리보기가 같이 쓰는 프린터 선택 |
| `docs/adding-a-printer.ko.md` | 언어·연결 추가 방법 (영어판과 같이 고친다) |
| `src-tauri/capabilities/` | 웹뷰 권한 (파일은 사용자가 대화상자로 고른 경로만) |

## 실행·검증

```bash
npm install
npm run tauri dev
npx tsc --noEmit && npm test && npm run build
cd src-tauri && cargo fmt --check && cargo clippy --all-targets -- -D warnings && cargo test
```

## 원칙·함정

- **미리보기 = 인쇄**: 인쇄 데이터는 `renderDocToPng(doc)` → Rust `mono.rs`에서만 나온다. 프린터 내장 글꼴·프린터 QR 명령을 쓰지 않는다
- 화면 캔버스와 `renderDocToPng`는 같은 `<ElementNode>`를 쓴다. 한쪽만 고치면 화면과 인쇄가 어긋난다
- 언어나 연결별 `if`·`match`를 `commands.rs`나 화면에 넣지 않는다. 능력(`Capabilities`)이나 칸 정의를 늘린다
- 좌표·크기는 프린터 도트(정수). 화면에만 mm로 보여 준다
- 인쇄는 사용자가 인쇄 대화상자에서 누를 때만. 테스트는 127.0.0.1의 가짜 프린터만 쓴다
- 실제 프린터 IP, 기기 이름, 회사·고객 양식, 비밀값을 커밋하지 않는다. 예시 주소는 `192.0.2.10`
- `window.confirm`·`alert` 대신 `useConfirm()`, 오류 문구는 `errorMessage()`
- 드래그 중에는 `setTransient`, 끝나면 `commitTransient`로 실행 취소를 한 번에 묶는다
- Tauri 명령은 Error가 아니라 문자열을 던진다

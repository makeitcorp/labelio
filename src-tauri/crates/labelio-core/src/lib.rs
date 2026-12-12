//! 1비트 변환, 프린터 언어, 표 파일 해석. 운영체제에 기대지 않아 웹(wasm32)에서도 컴파일된다.
//! 소켓, 파일, 설정 저장은 앱(`src-tauri`)이 맡고 여기에는 trait만 둔다.

pub mod fields;
pub mod language;
pub mod mono;
pub mod pages;
pub mod printer;
pub mod profile;
pub mod registry;
pub mod status;
pub mod table;
pub mod transport;

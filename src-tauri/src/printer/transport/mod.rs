//! 쓸 수 있는 연결 방식. 새 연결은 여기에 파일과 한 줄을 더한다.

mod file;
mod tcp;

use labelio_core::transport::TransportKind;

pub fn builtin() -> Vec<Box<dyn TransportKind>> {
    vec![Box::new(tcp::Tcp), Box::new(file::ToFile)]
}

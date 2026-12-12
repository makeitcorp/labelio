//! 연결: 바이트를 주고받는 길. 무엇을 보내는지는 모른다.

pub mod file;
#[cfg(test)]
pub mod memory;
pub mod tcp;

use std::{
    io::{self, ErrorKind},
    time::{Duration, Instant},
};

use super::fields::{FieldDef, Values};

/// 응답이 끝없이 들어와도 여기서 끊는다
const MAX_REPLY: usize = 4096;

/// 연결 방식 하나. 등록부에 들어간다
pub trait TransportKind: Send + Sync {
    /// 프로필에 저장되므로 한번 정하면 바꾸지 않는다
    fn id(&self) -> &'static str;
    fn name(&self) -> &'static str;
    /// 프린터의 응답을 읽을 수 있는지
    fn bidirectional(&self) -> bool;
    /// 사용자가 채울 칸. `create`는 이 정의로 검사를 마친 값을 받는다
    fn fields(&self) -> Vec<FieldDef>;
    /// 저장할 때도 값을 검사하려고 부르므로 여기서 연결하지 않는다
    fn create(&self, values: &Values) -> Result<Box<dyn Transport>, String>;
}

/// 주소까지 정해진 연결
pub trait Transport: Send {
    /// 오류는 사용자가 읽을 문장이다
    fn open(&self) -> Result<Box<dyn Connection>, String>;
}

pub trait Connection {
    fn write_all(&mut self, data: &[u8]) -> io::Result<()>;
    /// 온 만큼 읽는다. `timeout` 안에 아무것도 안 오면 시간 초과, 상대가 닫았으면 0
    fn read(&mut self, buf: &mut [u8], timeout: Duration) -> io::Result<usize>;
    /// 보낸 것이 끝까지 나가게 하고 닫는다. 그냥 버리면 끝부분이 사라질 수 있다
    fn close(self: Box<Self>) -> io::Result<()>;
}

/// `done`이 참이 될 때까지 읽는다. 조금씩 계속 보내는 상대에게도 전체 시간을 지킨다
pub fn read_until(
    conn: &mut dyn Connection,
    timeout: Duration,
    done: impl Fn(&[u8]) -> bool,
) -> io::Result<Vec<u8>> {
    let deadline = Instant::now() + timeout;
    let mut reply = Vec::new();
    let mut chunk = [0; 512];
    while !done(&reply) && reply.len() < MAX_REPLY {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Err(ErrorKind::TimedOut.into());
        }
        match conn.read(&mut chunk, left) {
            Ok(0) => return Err(ErrorKind::UnexpectedEof.into()),
            Ok(n) => reply.extend_from_slice(&chunk[..n]),
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
    Ok(reply)
}

/// 읽기 타임아웃은 유닉스에서 WouldBlock, 윈도우에서 TimedOut으로 온다
pub fn is_timeout(e: &io::Error) -> bool {
    matches!(e.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock)
}

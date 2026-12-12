//! 테스트용 가짜 프린터. 받은 바이트를 기록하고 정해 둔 응답을 돌려준다

use std::{
    io::{self, ErrorKind},
    sync::{Arc, Mutex},
    time::Duration,
};

use super::{Connection, Transport, TransportKind};
use crate::printer::fields::{FieldDef, Values};

#[derive(Clone, Default)]
pub struct Memory(Arc<Mutex<State>>);

#[derive(Default)]
struct State {
    replies: Vec<(Vec<u8>, Vec<u8>)>,
    fail_after: Option<usize>,
    refuse: bool,
    written: Vec<u8>,
    incoming: Vec<u8>,
    closed: bool,
}

impl Memory {
    /// 받은 바이트가 `request`로 끝나면 `reply`를 보낸다
    pub fn reply(self, request: &[u8], reply: &[u8]) -> Self {
        self.state(|s| s.replies.push((request.into(), reply.into())));
        self
    }

    /// 이만큼 받은 뒤에는 쓰기가 실패한다
    pub fn fail_after(self, bytes: usize) -> Self {
        self.state(|s| s.fail_after = Some(bytes));
        self
    }

    /// 연결부터 실패한다
    pub fn refuse(self) -> Self {
        self.state(|s| s.refuse = true);
        self
    }

    pub fn written(&self) -> Vec<u8> {
        self.state(|s| s.written.clone())
    }

    pub fn closed(&self) -> bool {
        self.state(|s| s.closed)
    }

    fn state<T>(&self, f: impl FnOnce(&mut State) -> T) -> T {
        f(&mut self.0.lock().unwrap())
    }
}

impl TransportKind for Memory {
    fn id(&self) -> &'static str {
        "memory"
    }

    fn name(&self) -> &'static str {
        "메모리"
    }

    fn bidirectional(&self) -> bool {
        true
    }

    fn fields(&self) -> Vec<FieldDef> {
        Vec::new()
    }

    fn create(&self, _: &Values) -> Result<Box<dyn Transport>, String> {
        Ok(Box::new(self.clone()))
    }
}

impl Transport for Memory {
    fn open(&self) -> Result<Box<dyn Connection>, String> {
        if self.state(|s| s.refuse) {
            return Err("연결하지 못했습니다.".into());
        }
        Ok(Box::new(self.clone()))
    }
}

impl Connection for Memory {
    fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        self.state(|s| {
            if s.fail_after
                .is_some_and(|limit| s.written.len() + data.len() > limit)
            {
                return Err(ErrorKind::BrokenPipe.into());
            }
            s.written.extend_from_slice(data);
            for (request, reply) in &s.replies {
                if s.written.ends_with(request) {
                    s.incoming.extend_from_slice(reply);
                }
            }
            Ok(())
        })
    }

    /// 응답이 쪼개져 와도 되는지 보려고 조금씩 준다. 줄 것이 없으면 기다리지 않고 시간 초과
    fn read(&mut self, buf: &mut [u8], _: Duration) -> io::Result<usize> {
        self.state(|s| {
            let n = s.incoming.len().min(buf.len()).min(7);
            if n == 0 {
                return Err(ErrorKind::TimedOut.into());
            }
            buf[..n].copy_from_slice(&s.incoming[..n]);
            s.incoming.drain(..n);
            Ok(n)
        })
    }

    fn close(self: Box<Self>) -> io::Result<()> {
        self.state(|s| s.closed = true);
        Ok(())
    }
}

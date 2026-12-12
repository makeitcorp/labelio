//! 기다릴 수 없는 곳(웹)에서 상태를 묻는 법.
//!
//! `Language::status`는 응답을 기다리며 멈추지만 브라우저의 연결은 비동기라 멈출 수 없다.
//! 그래서 받은 것이 모자라면 거기서 그만두고, 새로 받은 것까지 붙여 처음부터 다시 부른다.
//! 같은 것을 받으면 같은 데까지 가므로 언어는 웹을 몰라도 된다.

use std::{
    io::{self, ErrorKind},
    time::Duration,
};

use crate::{language::Language, printer::PrinterStatus, transport::Connection};

/// 기다린 결과
#[derive(Debug, Clone)]
pub enum Received {
    Data { bytes: Vec<u8>, elapsed: Duration },
    TimedOut,
    Closed,
}

#[derive(Debug, PartialEq)]
pub struct Step {
    /// 먼저 보낼 것. 비어 있을 수 있다
    pub write: Vec<u8>,
    pub next: Next,
}

#[derive(Debug, PartialEq)]
pub enum Next {
    /// 이만큼 기다린 결과를 `next`에 넘긴다
    Read(Duration),
    Done(PrinterStatus),
}

pub struct StatusSession {
    language: Box<dyn Language>,
    received: Vec<Received>,
    /// 이미 내보낸 바이트 수. 다시 부르면 같은 것을 또 쓰므로 그만큼 건너뛴다
    sent: usize,
}

impl StatusSession {
    pub fn new(language: Box<dyn Language>) -> Result<Self, String> {
        if !language.capabilities().status {
            return Err("이 프린터는 상태를 조회할 수 없습니다.".into());
        }
        Ok(Self {
            language,
            received: Vec::new(),
            sent: 0,
        })
    }

    /// 처음에는 없음을, 그다음부터는 기다린 결과를 넘긴다
    pub fn next(&mut self, received: Option<Received>) -> Step {
        self.received.extend(received);
        let mut replay = Replay {
            received: &self.received,
            offset: 0,
            written: Vec::new(),
            waiting: None,
        };
        let status = self.language.status(&mut replay);
        let next = match replay.waiting {
            Some(timeout) => Next::Read(timeout),
            None => Next::Done(status),
        };
        let write = replay.written.split_off(self.sent);
        self.sent += write.len();
        Step { write, next }
    }
}

struct Replay<'a> {
    received: &'a [Received],
    /// `received`의 첫 덩어리에서 이미 읽은 만큼
    offset: usize,
    written: Vec<u8>,
    /// 받은 것이 모자라 멈춘 자리. 그 뒤로 언어가 하는 일은 버린다
    waiting: Option<Duration>,
}

impl Connection for Replay<'_> {
    fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        if self.waiting.is_some() {
            return Err(ErrorKind::Other.into());
        }
        self.written.extend_from_slice(data);
        Ok(())
    }

    fn read(&mut self, buf: &mut [u8], left: &mut Duration) -> io::Result<usize> {
        if self.waiting.is_some() {
            return Err(ErrorKind::Other.into());
        }
        match self.received.first() {
            None => {
                self.waiting = Some(*left);
                Err(ErrorKind::Other.into())
            }
            Some(Received::Data { bytes, elapsed }) => {
                if self.offset == 0 {
                    *left = left.saturating_sub(*elapsed);
                }
                let rest = &bytes[self.offset..];
                let n = rest.len().min(buf.len());
                buf[..n].copy_from_slice(&rest[..n]);
                self.offset += n;
                if self.offset == bytes.len() {
                    self.received = &self.received[1..];
                    self.offset = 0;
                }
                Ok(n)
            }
            Some(Received::TimedOut) => {
                self.received = &self.received[1..];
                *left = Duration::ZERO;
                Err(ErrorKind::TimedOut.into())
            }
            // 닫힌 연결은 계속 닫혀 있다
            Some(Received::Closed) => Ok(0),
        }
    }

    fn close(self: Box<Self>) -> io::Result<()> {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::{language::builtin, transport::memory::Memory};

    const HS: &[u8] = b"\x02030,0,0,0160,000,0,0,0,000,0,0,0\x03\r\n\
        \x02000,0,0,0,1,2,4,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n";
    const GETVARS: &[u8] =
        b"! U1 getvar \"ezpl.print_width\"\r\n! U1 getvar \"zpl.label_length\"\r\n";

    fn session(id: &str) -> StatusSession {
        let language = builtin().into_iter().find(|l| l.id() == id).unwrap();
        StatusSession::new(language).unwrap()
    }

    fn data(bytes: &[u8], ms: u64) -> Option<Received> {
        Some(Received::Data {
            bytes: bytes.to_vec(),
            elapsed: Duration::from_millis(ms),
        })
    }

    fn read(ms: u64) -> Next {
        Next::Read(Duration::from_millis(ms))
    }

    #[test]
    fn asks_step_by_step_and_matches_the_blocking_result() {
        let mut session = session("zpl");
        let step = session.next(None);
        assert_eq!(
            (step.write.as_slice(), step.next),
            (&b"~HS\r\n"[..], read(3000))
        );
        // 쪼개져 온 응답. 기다린 시간만큼 남은 시간이 준다
        let step = session.next(data(&HS[..20], 1000));
        assert_eq!((step.write.as_slice(), step.next), (&b""[..], read(2000)));
        let step = session.next(data(&HS[20..], 5));
        assert_eq!((step.write.as_slice(), step.next), (GETVARS, read(3000)));
        let step = session.next(data(b"\"480\"\"320\"", 5));

        let mut printer = Memory::default()
            .reply(b"~HS\r\n", HS)
            .reply(GETVARS, b"\"480\"\"320\"");
        let expected = session.language.status(&mut printer);
        assert_eq!(expected.label_width_dots, Some(480));
        assert!(step.write.is_empty());
        assert_eq!(step.next, Next::Done(expected));
    }

    #[test]
    fn optional_second_question_may_time_out() {
        let mut session = session("zpl");
        session.next(None);
        session.next(data(HS, 5));
        let Next::Done(status) = session.next(Some(Received::TimedOut)).next else {
            panic!("끝나지 않았다");
        };
        assert!(status.ready);
        assert_eq!(status.label_length_dots, Some(160));
    }

    #[test]
    fn silent_or_closed_printer_is_offline() {
        for (received, word) in [
            (Received::TimedOut, "응답하지 않습니다"),
            (Received::Closed, "끊겼습니다"),
        ] {
            let mut session = session("tspl");
            let step = session.next(None);
            assert_eq!(
                (step.write.as_slice(), step.next),
                (&b"\x1B!?"[..], read(3000))
            );
            let Next::Done(status) = session.next(Some(received)).next else {
                panic!("끝나지 않았다");
            };
            assert!(!status.online);
            assert!(status.message.contains(word), "{}", status.message);
        }
    }
}

//! ZPL 프린터 (TCP, 보통 9100 포트)

use std::{
    io::{self, ErrorKind, Read, Write},
    net::{Shutdown, SocketAddr, TcpStream, ToSocketAddrs},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

use super::{PrintJob, PrinterDriver, PrinterStatus};
use crate::zpl;

const STX: u8 = 0x02;
const ETX: u8 = 0x03;
/// `~HS` 응답은 STX..ETX로 싸인 3줄이다
const HS_LINES: usize = 3;
const GETVARS: &[u8] = b"! U1 getvar \"ezpl.print_width\"\r\n! U1 getvar \"zpl.label_length\"\r\n";
/// 응답이 끝없이 들어와도 여기서 끊는다
const MAX_REPLY: usize = 4096;

#[derive(Clone, Copy)]
struct Timeouts {
    connect: Duration,
    reply: Duration,
    /// 한 바이트도 더 못 보낸 채 기다리는 한도. 프린터 버퍼가 차면 앞 라벨이
    /// 인쇄될 때까지 멈추는 것이 정상이라 넉넉히 둔다
    write: Duration,
    /// 다 보낸 뒤 프린터가 받아 가기를 기다리는 한도
    drain: Duration,
}

pub struct ZplTcp {
    host: String,
    port: u16,
    timeouts: Timeouts,
}

impl ZplTcp {
    pub fn new(host: &str, port: u16) -> Self {
        Self {
            host: host.to_owned(),
            port,
            timeouts: Timeouts {
                connect: Duration::from_secs(3),
                reply: Duration::from_secs(3),
                write: Duration::from_secs(60),
                drain: Duration::from_millis(500),
            },
        }
    }

    fn connect(&self) -> io::Result<TcpStream> {
        let deadline = Instant::now() + self.timeouts.connect;
        let mut last_error = io::Error::new(ErrorKind::NotFound, "주소를 찾을 수 없음");
        for addr in self.resolve()? {
            let left = deadline.saturating_duration_since(Instant::now());
            if left.is_zero() {
                return Err(ErrorKind::TimedOut.into());
            }
            match TcpStream::connect_timeout(&addr, left) {
                Ok(stream) => {
                    stream.set_write_timeout(Some(self.timeouts.write))?;
                    return Ok(stream);
                }
                Err(e) => last_error = e,
            }
        }
        Err(last_error)
    }

    /// 운영체제의 이름 풀이에는 타임아웃이 없어 따로 돌리고 기다리는 시간만 자른다
    fn resolve(&self) -> io::Result<Vec<SocketAddr>> {
        if let Ok(ip) = self.host.parse() {
            return Ok(vec![SocketAddr::new(ip, self.port)]);
        }
        let target = (self.host.clone(), self.port);
        let (tx, rx) = mpsc::channel();
        thread::spawn(move || {
            let _ = tx.send(target.to_socket_addrs().map(Iterator::collect));
        });
        rx.recv_timeout(self.timeouts.connect)
            .map_err(|_| io::Error::from(ErrorKind::TimedOut))?
    }

    fn query_status(&self, stream: &mut TcpStream) -> io::Result<PrinterStatus> {
        stream.write_all(b"~HS\r\n")?;
        let reply = read_until(stream, self.timeouts.reply, |buf| {
            count(buf, ETX) >= HS_LINES
        })?;
        let Some(host_status) = HostStatus::parse(&reply) else {
            return Ok(offline(
                "연결은 됐지만 상태 응답을 알아볼 수 없습니다. ZPL 프린터인지 확인해 주세요."
                    .into(),
            ));
        };

        // SGD를 모르는 기종도 있으니 라벨 크기를 못 읽는 것은 오류가 아니다
        let (width, length) = stream
            .write_all(GETVARS)
            .and_then(|()| read_until(stream, self.timeouts.reply, |buf| count(buf, b'"') >= 4))
            .map(|reply| parse_getvars(&reply))
            .unwrap_or_default();
        Ok(host_status.into_status(width, length))
    }
}

impl PrinterDriver for ZplTcp {
    fn status(&self) -> PrinterStatus {
        let mut stream = match self.connect() {
            Ok(stream) => stream,
            Err(e) => return offline(connect_message(&e)),
        };
        self.query_status(&mut stream).unwrap_or_else(|e| {
            offline(if is_timeout(&e) {
                "연결은 됐지만 프린터가 상태 요청에 응답하지 않습니다.".into()
            } else {
                format!("프린터 상태를 읽다가 연결이 끊겼습니다: {e}")
            })
        })
    }

    fn print(&self, jobs: &[PrintJob]) -> Result<(), String> {
        let total = jobs.len();
        let mut stream = self.connect().map_err(|e| {
            format!(
                "{} {total}장 중 1번째 장부터 보내지 못했습니다.",
                connect_message(&e)
            )
        })?;
        for (index, job) in jobs.iter().enumerate() {
            stream
                .write_all(zpl::encode(&job.bitmap, job.copies).as_bytes())
                .map_err(|e| send_message(&e, index + 1, total))?;
        }
        finish(&mut stream, self.timeouts.drain).map_err(|e| send_message(&e, total, total))
    }
}

/// 보낸 직후 소켓을 그냥 닫으면 안 읽은 응답이 있을 때 RST가 나가 끝부분이 사라질 수 있다
fn finish(stream: &mut TcpStream, wait: Duration) -> io::Result<()> {
    stream.flush()?;
    stream.shutdown(Shutdown::Write)?;
    match read_until(stream, wait, |_| false) {
        // 먼저 닫거나 계속 열어 두는 프린터 모두 정상
        Err(e) if is_timeout(&e) || e.kind() == ErrorKind::UnexpectedEof => Ok(()),
        Err(e) => Err(e),
        Ok(_) => Ok(()),
    }
}

/// `done`이 참이 될 때까지 읽는다. 조금씩 계속 보내는 상대에게도 전체 시간을 지킨다
fn read_until(
    stream: &mut TcpStream,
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
        stream.set_read_timeout(Some(left))?;
        match stream.read(&mut chunk) {
            Ok(0) => return Err(ErrorKind::UnexpectedEof.into()),
            Ok(n) => reply.extend_from_slice(&chunk[..n]),
            Err(e) if e.kind() == ErrorKind::Interrupted => {}
            Err(e) => return Err(e),
        }
    }
    Ok(reply)
}

fn count(buf: &[u8], byte: u8) -> usize {
    buf.iter().filter(|b| **b == byte).count()
}

/// 읽기 타임아웃은 유닉스에서 WouldBlock, 윈도우에서 TimedOut으로 온다
fn is_timeout(e: &io::Error) -> bool {
    matches!(e.kind(), ErrorKind::TimedOut | ErrorKind::WouldBlock)
}

fn offline(message: String) -> PrinterStatus {
    PrinterStatus {
        message,
        ..Default::default()
    }
}

fn connect_message(e: &io::Error) -> String {
    if is_timeout(e) {
        "프린터가 응답하지 않습니다. 전원과 네트워크, 주소를 확인해 주세요.".into()
    } else if e.kind() == ErrorKind::ConnectionRefused {
        "프린터가 연결을 거부했습니다. 포트 번호를 확인해 주세요.".into()
    } else {
        format!("프린터에 연결하지 못했습니다: {e}.")
    }
}

fn send_message(e: &io::Error, page: usize, total: usize) -> String {
    let reason = if is_timeout(e) {
        "프린터가 데이터를 더 받지 않습니다".to_owned()
    } else {
        format!("연결이 끊겼습니다({e})")
    };
    format!(
        "{total}장 중 {page}번째 장을 보내다 실패했습니다: {reason}. \
         앞의 장은 이미 인쇄됐을 수 있으니 프린터를 확인해 주세요."
    )
}

#[derive(Debug, PartialEq, Eq)]
struct HostStatus {
    paper_out: bool,
    paused: bool,
    head_open: bool,
    ribbon_out: bool,
    label_length: Option<u32>,
}

impl HostStatus {
    /// 1번 줄: 통신설정,용지없음,일시정지,라벨길이,...
    /// 2번 줄: 기능설정,미사용,헤드열림,리본없음,...
    fn parse(reply: &[u8]) -> Option<Self> {
        let text = String::from_utf8_lossy(reply);
        let lines: Vec<Vec<&str>> = text
            .split(STX as char)
            .skip(1)
            .filter_map(|part| part.split_once(ETX as char))
            .map(|(line, _)| line.split(',').map(str::trim).collect())
            .collect();
        let [first, second, _] = lines.as_slice() else {
            return None;
        };
        let flag = |line: &[&str], index: usize| match line.get(index).copied() {
            Some("0") => Some(false),
            Some("1") => Some(true),
            _ => None,
        };
        Some(Self {
            paper_out: flag(first, 1)?,
            paused: flag(first, 2)?,
            head_open: flag(second, 2)?,
            ribbon_out: flag(second, 3)?,
            label_length: first.get(3).and_then(|v| positive(v)),
        })
    }

    fn into_status(self, width: Option<u32>, length: Option<u32>) -> PrinterStatus {
        let problems: Vec<&str> = [
            (self.head_open, "헤드 열림"),
            (self.paper_out, "용지 없음"),
            (self.ribbon_out, "리본 없음"),
            (self.paused, "일시정지"),
        ]
        .into_iter()
        .filter_map(|(on, label)| on.then_some(label))
        .collect();
        PrinterStatus {
            online: true,
            ready: problems.is_empty(),
            paused: self.paused,
            paper_out: self.paper_out,
            ribbon_out: self.ribbon_out,
            head_open: self.head_open,
            label_width_dots: width,
            label_length_dots: length.or(self.label_length),
            message: if problems.is_empty() {
                "인쇄할 수 있습니다.".into()
            } else {
                format!("확인 필요: {}", problems.join(", "))
            },
        }
    }
}

/// getvar 두 개의 응답 `"832""160"`. 모르는 변수는 `"?"`로 온다
fn parse_getvars(reply: &[u8]) -> (Option<u32>, Option<u32>) {
    let text = String::from_utf8_lossy(reply);
    let mut values = text.split('"').skip(1).step_by(2).map(positive);
    (values.next().flatten(), values.next().flatten())
}

fn positive(value: &str) -> Option<u32> {
    value.trim().parse().ok().filter(|v| *v > 0)
}

#[cfg(test)]
mod tests {
    use std::{net::TcpListener, thread::JoinHandle};

    use super::*;
    use crate::mono::MonoBitmap;

    const READY: &[u8] = b"\x02030,0,0,0160,000,0,0,0,000,0,0,0\x03\r\n\
        \x02000,0,0,0,1,2,4,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n";

    fn driver(port: u16) -> ZplTcp {
        let mut driver = ZplTcp::new("127.0.0.1", port);
        driver.timeouts = Timeouts {
            connect: Duration::from_secs(1),
            reply: Duration::from_millis(200),
            write: Duration::from_millis(500),
            drain: Duration::from_millis(100),
        };
        driver
    }

    fn serve<T: Send + 'static>(
        handler: impl FnOnce(TcpStream) -> T + Send + 'static,
    ) -> (ZplTcp, JoinHandle<T>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let driver = driver(listener.local_addr().unwrap().port());
        let handle = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            handler(stream)
        });
        (driver, handle)
    }

    fn expect(stream: &mut TcpStream, expected: &[u8]) {
        let mut buf = vec![0; expected.len()];
        stream.read_exact(&mut buf).unwrap();
        assert_eq!(buf, expected);
    }

    fn job(bitmap: MonoBitmap, copies: u32) -> PrintJob {
        PrintJob { bitmap, copies }
    }

    fn page(byte: u8) -> MonoBitmap {
        MonoBitmap {
            width: 8,
            height: 1,
            data: vec![byte],
        }
    }

    #[test]
    fn parses_host_status_flags() {
        assert_eq!(
            HostStatus::parse(READY).unwrap(),
            HostStatus {
                paper_out: false,
                paused: false,
                head_open: false,
                ribbon_out: false,
                label_length: Some(160),
            }
        );
        let reply = b"\x02030,1,1,0000,000,0,0,0,000,0,0,0\x03\r\n\
            \x02000,0,1,1,1,2,4,0,00000000,1,000\x03\r\n\x021234,0\x03\r\n";
        let status = HostStatus::parse(reply).unwrap().into_status(None, None);
        assert!(status.online && !status.ready);
        assert!(status.paper_out && status.paused && status.head_open && status.ribbon_out);
        assert_eq!(status.label_length_dots, None);
        assert_eq!(
            status.message,
            "확인 필요: 헤드 열림, 용지 없음, 리본 없음, 일시정지"
        );

        assert_eq!(HostStatus::parse(b""), None);
        assert_eq!(HostStatus::parse(b"\x02a\x03\x02b\x03\x02c\x03"), None);
    }

    #[test]
    fn parses_getvar_replies() {
        assert_eq!(parse_getvars(b"\"832\"\"160\""), (Some(832), Some(160)));
        assert_eq!(parse_getvars(b"\"?\"\r\n\"160\"\r\n"), (None, Some(160)));
        assert_eq!(parse_getvars(b""), (None, None));
    }

    #[test]
    fn status_reads_flags_and_label_size() {
        let (driver, server) = serve(|mut stream| {
            expect(&mut stream, b"~HS\r\n");
            // 응답이 쪼개져 와도 읽는다
            stream.write_all(&READY[..20]).unwrap();
            thread::sleep(Duration::from_millis(30));
            stream.write_all(&READY[20..]).unwrap();
            expect(&mut stream, GETVARS);
            stream.write_all(b"\"480\"\"320\"").unwrap();
        });
        let status = driver.status();
        server.join().unwrap();
        assert!(status.online && status.ready);
        assert_eq!(status.label_width_dots, Some(480));
        assert_eq!(status.label_length_dots, Some(320));
    }

    #[test]
    fn status_works_without_getvar_support() {
        let (driver, server) = serve(|mut stream| {
            expect(&mut stream, b"~HS\r\n");
            stream.write_all(READY).unwrap();
            let _ = stream.read_to_end(&mut Vec::new());
        });
        let status = driver.status();
        server.join().unwrap();
        assert!(status.online && status.ready);
        assert_eq!(status.label_width_dots, None);
        assert_eq!(status.label_length_dots, Some(160));
    }

    #[test]
    fn silent_or_missing_printer_is_offline() {
        let (driver, server) = serve(|mut stream| {
            let _ = stream.read_to_end(&mut Vec::new());
        });
        let started = Instant::now();
        let status = driver.status();
        assert!(started.elapsed() < Duration::from_secs(2));
        server.join().unwrap();
        assert!(!status.online && !status.ready);
        assert!(
            status.message.contains("응답하지 않습니다"),
            "{}",
            status.message
        );

        // 리스너가 닫힌 포트
        let status = driver.status();
        assert!(!status.online);
        assert!(!status.message.is_empty());
    }

    #[test]
    fn prints_all_pages_on_one_connection() {
        let (driver, server) = serve(|mut stream| {
            let mut received = String::new();
            stream.read_to_string(&mut received).unwrap();
            received
        });
        driver
            .print(&[job(page(0xF0), 3), job(page(0x0F), 1)])
            .unwrap();
        assert_eq!(
            server.join().unwrap(),
            "^XA^PW8^LL1^LH0,0^FO0,0^GFA,1,1,1,F0^FS^PQ3^XZ\
             ^XA^PW8^LL1^LH0,0^FO0,0^GFA,1,1,1,0F^FS^PQ1^XZ"
        );
    }

    #[test]
    fn print_reports_which_page_failed() {
        // 첫 장만 받고 멈춘 프린터. 소켓 버퍼보다 큰 두 번째 장에서 막힌다
        let (release, wait) = mpsc::channel::<()>();
        let (driver, server) = serve(move |stream| {
            let _ = wait.recv();
            drop(stream);
        });
        let big = MonoBitmap {
            width: 8000,
            height: 16_000,
            data: vec![0; 16_000_000],
        };
        let error = driver
            .print(&[job(page(0xFF), 1), job(big, 1)])
            .unwrap_err();
        release.send(()).unwrap();
        server.join().unwrap();
        assert!(error.contains("2장 중 2번째 장"), "{error}");
    }

    #[test]
    fn print_reports_connection_failure() {
        let port = {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        let error = driver(port).print(&[job(page(0xFF), 1)]).unwrap_err();
        assert!(error.contains("1번째 장"), "{error}");
    }
}

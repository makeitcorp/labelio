//! 네트워크 프린터 (TCP, 보통 9100 포트)

use std::{
    io::{self, ErrorKind, Read, Write},
    net::{Shutdown, SocketAddr, TcpStream, ToSocketAddrs},
    sync::mpsc,
    thread,
    time::{Duration, Instant},
};

use labelio_core::{
    fields::{FieldDef, Values, number, text},
    transport::{Connection, Transport, TransportKind, is_timeout, read_until},
};

pub struct Tcp;

impl TransportKind for Tcp {
    fn id(&self) -> &'static str {
        "tcp"
    }

    fn name(&self) -> &'static str {
        "네트워크 (TCP)"
    }

    fn bidirectional(&self) -> bool {
        true
    }

    fn fields(&self) -> Vec<FieldDef> {
        vec![
            FieldDef::text("host", "주소")
                .required()
                .placeholder("192.0.2.10"),
            FieldDef::number("port", "포트", 1, 65535)
                .required()
                .default(9100),
        ]
    }

    fn create(&self, values: &Values) -> Result<Box<dyn Transport>, String> {
        let host = text(values, "host").unwrap_or_default();
        // URL을 그대로 붙여 넣으면 연결할 때 가서야 알 수 없는 오류로 끝난다
        if host.contains(|c: char| c.is_whitespace() || c == '/') {
            return Err(
                "주소는 http:// 없이 IP나 이름만 입력해 주세요. 빈칸과 /는 쓸 수 없습니다.".into(),
            );
        }
        let port = number(values, "port").and_then(|n| u16::try_from(n).ok());
        Ok(Box::new(TcpTransport {
            host: host.to_owned(),
            port: port.ok_or("포트는 1~65535 사이로 입력해 주세요.")?,
            timeouts: Timeouts {
                connect: Duration::from_secs(3),
                write: Duration::from_secs(60),
                drain: Duration::from_millis(500),
            },
        }))
    }
}

#[derive(Clone, Copy)]
struct Timeouts {
    connect: Duration,
    /// 한 바이트도 더 못 보낸 채 기다리는 한도. 프린터 버퍼가 차면 앞 라벨이
    /// 인쇄될 때까지 멈추는 것이 정상이라 넉넉히 둔다
    write: Duration,
    /// 다 보낸 뒤 프린터가 받아 가기를 기다리는 한도
    drain: Duration,
}

struct TcpTransport {
    host: String,
    port: u16,
    timeouts: Timeouts,
}

impl TcpTransport {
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
}

impl Transport for TcpTransport {
    fn open(&self) -> Result<Box<dyn Connection>, String> {
        let stream = self.connect().map_err(|e| connect_message(&e))?;
        Ok(Box::new(TcpConnection {
            stream,
            drain: self.timeouts.drain,
        }))
    }
}

struct TcpConnection {
    stream: TcpStream,
    drain: Duration,
}

impl Connection for TcpConnection {
    fn write_all(&mut self, data: &[u8]) -> io::Result<()> {
        self.stream.write_all(data)
    }

    fn read(&mut self, buf: &mut [u8], left: &mut Duration) -> io::Result<usize> {
        let started = Instant::now();
        self.stream.set_read_timeout(Some(*left))?;
        let result = self.stream.read(buf);
        *left = left.saturating_sub(started.elapsed());
        result
    }

    /// 보낸 직후 소켓을 그냥 닫으면 안 읽은 응답이 있을 때 RST가 나가 끝부분이 사라질 수 있다
    fn close(mut self: Box<Self>) -> io::Result<()> {
        self.stream.flush()?;
        self.stream.shutdown(Shutdown::Write)?;
        let wait = self.drain;
        match read_until(&mut *self, wait, |_| false) {
            // 먼저 닫거나 계속 열어 두는 프린터 모두 정상
            Err(e) if is_timeout(&e) || e.kind() == ErrorKind::UnexpectedEof => Ok(()),
            Err(e) => Err(e),
            Ok(_) => Ok(()),
        }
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

#[cfg(test)]
mod tests {
    use std::{net::TcpListener, thread::JoinHandle};

    use super::*;

    fn transport(port: u16) -> TcpTransport {
        TcpTransport {
            host: "127.0.0.1".into(),
            port,
            timeouts: Timeouts {
                connect: Duration::from_secs(1),
                write: Duration::from_millis(500),
                drain: Duration::from_millis(100),
            },
        }
    }

    fn serve<T: Send + 'static>(
        handler: impl FnOnce(TcpStream) -> T + Send + 'static,
    ) -> (TcpTransport, JoinHandle<T>) {
        let listener = TcpListener::bind("127.0.0.1:0").unwrap();
        let transport = transport(listener.local_addr().unwrap().port());
        let handle = thread::spawn(move || {
            let (stream, _) = listener.accept().unwrap();
            stream
                .set_read_timeout(Some(Duration::from_secs(5)))
                .unwrap();
            handler(stream)
        });
        (transport, handle)
    }

    #[test]
    fn sends_everything_before_closing() {
        let (transport, server) = serve(|mut stream| {
            // 프린터가 보낸 응답을 앱이 안 읽어도 데이터가 잘리지 않아야 한다
            stream.write_all(b"unread").unwrap();
            let mut received = Vec::new();
            stream.read_to_end(&mut received).unwrap();
            received
        });
        let mut conn = transport.open().unwrap();
        let data = vec![7; 300_000];
        conn.write_all(&data).unwrap();
        conn.close().unwrap();
        assert_eq!(server.join().unwrap(), data);
    }

    #[test]
    fn reads_split_replies_and_times_out() {
        let (transport, server) = serve(|mut stream| {
            stream.write_all(b"ab").unwrap();
            thread::sleep(Duration::from_millis(30));
            stream.write_all(b"c;").unwrap();
            let _ = stream.read_to_end(&mut Vec::new());
        });
        let mut conn = transport.open().unwrap();
        let reply = read_until(&mut *conn, Duration::from_secs(1), |b| b.ends_with(b";"));
        assert_eq!(reply.unwrap(), b"abc;");

        let started = Instant::now();
        let error = read_until(&mut *conn, Duration::from_millis(100), |_| false).unwrap_err();
        assert!(is_timeout(&error), "{error}");
        assert!(started.elapsed() < Duration::from_secs(2));
        drop(conn);
        server.join().unwrap();
    }

    /// 조금씩 계속 보내는 상대에게 끝없이 붙잡히지 않는다
    #[test]
    fn trickling_replies_do_not_extend_the_timeout() {
        let (transport, server) = serve(|mut stream| {
            while stream.write_all(b".").is_ok() {
                thread::sleep(Duration::from_millis(20));
            }
        });
        let mut conn = transport.open().unwrap();
        let started = Instant::now();
        let error = read_until(&mut *conn, Duration::from_millis(200), |_| false).unwrap_err();
        assert!(is_timeout(&error), "{error}");
        assert!(started.elapsed() < Duration::from_secs(1));
        drop(conn);
        server.join().unwrap();
    }

    #[test]
    fn write_stops_when_printer_stops_receiving() {
        let (release, wait) = mpsc::channel::<()>();
        let (transport, server) = serve(move |stream| {
            let _ = wait.recv();
            drop(stream);
        });
        let mut conn = transport.open().unwrap();
        let error = conn.write_all(&vec![0; 32_000_000]).unwrap_err();
        release.send(()).unwrap();
        server.join().unwrap();
        assert!(is_timeout(&error), "{error}");
    }

    #[test]
    fn rejects_addresses_that_are_not_hosts() {
        let create = |host: &str| {
            let mut values = Values::new();
            values.insert("host".into(), host.into());
            values.insert("port".into(), 9100.into());
            Tcp.create(&values).is_ok()
        };
        for good in ["192.0.2.10", "printer.local", "2001:db8::1"] {
            assert!(create(good), "{good}");
        }
        for bad in ["http://192.0.2.10", "192.0.2.10/print", "192.0.2. 10"] {
            assert!(!create(bad), "{bad}");
        }
    }

    #[test]
    fn explains_refused_connection() {
        let port = {
            let listener = TcpListener::bind("127.0.0.1:0").unwrap();
            listener.local_addr().unwrap().port()
        };
        let Err(error) = transport(port).open() else {
            panic!("닫힌 포트에 연결됐다");
        };
        assert!(
            error.contains("거부") || error.contains("못했습니다"),
            "{error}"
        );
    }
}

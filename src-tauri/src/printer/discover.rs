//! 네트워크의 지브라 프린터 찾기 (UDP 4201).
//! 9100 포트에 말을 걸면 다른 회사 프린터는 그대로 종이에 찍으므로, 인쇄와 상관없는 검색 포트만 쓴다.

use std::{
    collections::{BTreeMap, BTreeSet},
    io,
    net::{IpAddr, Ipv4Addr, SocketAddr, UdpSocket},
    thread,
    time::{Duration, Instant},
};

use serde::Serialize;

const PORT: u16 = 4201;
const ASK: [u8; 6] = [0x2E, 0x2C, 0x3A, 0x01, 0x00, 0x00];
const REPLY_HEAD: &[u8] = b":,.";
/// 응답에서 제품 이름이 있는 자리
const PRODUCT: std::ops::Range<usize> = 12..32;
const WAIT: Duration = Duration::from_millis(2500);
const DEFAULT_DPI: u32 = 203;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FoundPrinter {
    pub host: String,
    /// 예: `ZT410`
    pub model: String,
    pub language: &'static str,
    pub dpi: u32,
}

/// `known`은 이미 등록한 주소. 그 대역도 같이 찾는다
pub fn find(known: &[String]) -> Result<Vec<FoundPrinter>, String> {
    let targets = targets(local_ip(), known);
    search(&targets, PORT, WAIT).map_err(|e| format!("네트워크에서 프린터를 찾지 못했습니다: {e}."))
}

/// 바깥으로 나갈 때 쓰는 이 컴퓨터의 주소. UDP의 connect는 아무것도 보내지 않는다
fn local_ip() -> Option<Ipv4Addr> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0)).ok()?;
    socket.connect((Ipv4Addr::new(192, 0, 2, 1), 9)).ok()?;
    match socket.local_addr().ok()?.ip() {
        IpAddr::V4(ip) => Some(ip),
        IpAddr::V6(_) => None,
    }
}

/// 방송은 공유기를 넘지 못해서 대역의 주소마다 묻는다. 사무실은 프린터와 무선 대역이
/// 나뉜 곳이 많아, 192.168을 쓰면 흔한 0번과 1번 대역까지 본다
fn targets(local: Option<Ipv4Addr>, known: &[String]) -> Vec<Ipv4Addr> {
    let mut nets = BTreeSet::new();
    let known = known.iter().filter_map(|host| host.parse().ok());
    for ip in local.into_iter().chain(known).filter(Ipv4Addr::is_private) {
        let [a, b, c, _] = ip.octets();
        nets.insert([a, b, c]);
        if [a, b] == [192, 168] {
            nets.extend([[a, b, 0], [a, b, 1]]);
        }
    }
    nets.into_iter()
        .flat_map(|[a, b, c]| (1..=254).map(move |d| Ipv4Addr::new(a, b, c, d)))
        .collect()
}

fn search(targets: &[Ipv4Addr], port: u16, wait: Duration) -> io::Result<Vec<FoundPrinter>> {
    let socket = UdpSocket::bind((Ipv4Addr::UNSPECIFIED, 0))?;
    for (i, ip) in targets.iter().enumerate() {
        // 없는 주소나 막힌 대역이 섞여 있는 것이 정상이다
        let _ = socket.send_to(&ASK, (*ip, port));
        // 한꺼번에 쏟으면 무선이나 공유기에서 버려진다
        if i % 32 == 31 {
            thread::sleep(Duration::from_millis(10));
        }
    }
    let mut found = BTreeMap::new();
    let deadline = Instant::now() + wait;
    let mut buf = [0; 2048];
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Ok(found.into_values().collect());
        }
        socket.set_read_timeout(Some(left))?;
        // Windows는 닫힌 포트의 거절을 여기서 오류로 준다. 시간이 다 될 때까지 계속 듣는다
        if let Ok((len, SocketAddr::V4(from))) = socket.recv_from(&mut buf)
            && let Some(printer) = parse(&buf[..len], *from.ip())
        {
            found.insert(*from.ip(), printer);
        }
    }
}

fn parse(reply: &[u8], from: Ipv4Addr) -> Option<FoundPrinter> {
    if !reply.starts_with(REPLY_HEAD) {
        return None;
    }
    // `ZTC ZT410-203dpi ZPL`
    let product: String = reply
        .get(PRODUCT)
        .unwrap_or_default()
        .iter()
        .take_while(|b| (b' '..=b'~').contains(*b))
        .map(|b| char::from(*b))
        .collect();
    let product = product.trim().trim_start_matches("ZTC ");
    let (model, rest) = product.split_once('-').unwrap_or((product, ""));
    let dpi = rest.split_once("dpi").and_then(|(n, _)| n.parse().ok());
    Some(FoundPrinter {
        host: from.to_string(),
        model: if model.is_empty() { "Zebra" } else { model }.to_owned(),
        language: "zpl",
        // 200과 203은 같은 밀도다
        dpi: dpi.filter(|d| *d != 200).unwrap_or(DEFAULT_DPI),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn reply(product: &[u8]) -> Vec<u8> {
        let mut reply = b":,.\x03V75\0\0\0\0\0".to_vec();
        reply.extend(product);
        reply.resize(376, 0);
        reply
    }

    #[test]
    fn reads_model_and_dpi() {
        let from = Ipv4Addr::new(192, 0, 2, 10);
        let read = |product: &[u8]| {
            let p = parse(&reply(product), from).unwrap();
            (p.host, p.model, p.dpi)
        };
        let host = || "192.0.2.10".to_owned();
        assert_eq!(
            read(b"ZTC ZT410-203dpi ZPL121814"),
            (host(), "ZT410".into(), 203)
        );
        assert_eq!(read(b"ZTC ZT411-300dpi ZPL"), (host(), "ZT411".into(), 300));
        assert_eq!(read(b""), (host(), "Zebra".into(), 203));
        assert_eq!(parse(b"hello", from), None);
        assert!(parse(b":,.", from).is_some());
    }

    #[test]
    fn looks_in_nearby_and_known_networks() {
        let local = Some(Ipv4Addr::new(192, 168, 30, 7));
        let nets = |list: Vec<Ipv4Addr>| -> BTreeSet<[u8; 3]> {
            list.iter()
                .map(|ip| [ip.octets()[0], ip.octets()[1], ip.octets()[2]])
                .collect()
        };
        assert_eq!(
            nets(targets(local, &["10.0.5.9".into(), "printer.local".into()])),
            BTreeSet::from([[10, 0, 5], [192, 168, 0], [192, 168, 1], [192, 168, 30]])
        );
        // 공인 주소의 대역은 남의 것이라 훑지 않는다
        assert!(targets(Some(Ipv4Addr::new(203, 0, 113, 5)), &[]).is_empty());
        assert!(targets(None, &[]).is_empty());
    }

    #[test]
    fn finds_a_printer_that_answers() {
        let printer = UdpSocket::bind("127.0.0.1:0").unwrap();
        let port = printer.local_addr().unwrap().port();
        let server = thread::spawn(move || {
            let mut buf = [0; 16];
            let (len, from) = printer.recv_from(&mut buf).unwrap();
            assert_eq!(buf[..len], ASK);
            printer
                .send_to(&reply(b"ZTC ZT410-203dpi ZPL"), from)
                .unwrap();
        });
        let found = search(&[Ipv4Addr::LOCALHOST], port, Duration::from_millis(500)).unwrap();
        server.join().unwrap();
        assert_eq!(found.len(), 1);
        assert_eq!(found[0].host, "127.0.0.1");
    }
}

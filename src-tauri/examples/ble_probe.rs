//! 실물 확인용: 찾기, 붙기, 롤 정보 묻기, 끊고 다시 붙기
use std::time::{Duration, Instant};

use labelio_lib::ble::{Ble, Event};

#[tokio::main(flavor = "multi_thread")]
async fn main() -> Result<(), String> {
    let ble = Ble::default();
    let found = ble.scan(Duration::from_secs(4)).await?;
    println!("찾음: {}대", found.len());
    for f in &found {
        println!("  {}", f.name);
    }
    let wanted = std::env::args().nth(1).unwrap_or_default();
    let Some(first) = found.iter().find(|f| f.name.starts_with(&wanted)) else {
        return Ok(());
    };
    for round in 1..=3 {
        let started = Instant::now();
        let (tx, mut rx) = tokio::sync::mpsc::unbounded_channel();
        ble.connect(&first.id, move |e| {
            let _ = tx.send(e);
        })
        .await?;
        let connected = started.elapsed();
        // 0x1a: 롤 정보
        ble.write(&first.id, &[0x55, 0x55, 0x1a, 0x01, 0x01, 0x1a, 0xaa, 0xaa])
            .await?;
        let reply = tokio::time::timeout(Duration::from_secs(3), rx.recv()).await;
        let size = match reply {
            Ok(Some(Event::Data(bytes))) => bytes.len(),
            Ok(Some(Event::Closed)) => {
                println!("  끊김");
                0
            }
            _ => 0,
        };
        println!("{round}회: 연결 {connected:?}, 응답 {size}바이트");
        ble.disconnect(&first.id).await;
        tokio::time::sleep(Duration::from_secs(2)).await;
    }
    Ok(())
}

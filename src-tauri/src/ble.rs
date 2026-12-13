//! 블루투스 LE 통로. 프린터와 주고받는 내용은 화면(JS)이 정하고 여기서는 바이트만 나른다.
//! release는 panic = "abort"라 여기서 패닉하면 앱이 꺼진다. unwrap을 쓰지 않는다.
use std::collections::HashMap;
use std::time::Duration;

use btleplug::api::{
    Central, CentralEvent, CharPropFlags, Characteristic, Manager as _, Peripheral as _,
    ScanFilter, WriteType,
};
use btleplug::platform::{Adapter, Manager, Peripheral};
use futures::StreamExt;
use serde::Serialize;
use tokio::sync::Mutex;
use tokio::task::JoinHandle;
use tokio::time::{Instant, sleep, timeout};
use uuid::Uuid;

/// 님봇 프린터가 광고하는 서비스
const NIIMBOT_SERVICE: Uuid = Uuid::from_u128(0xe7810a71_73ae_499d_8c15_faa9aef0c3f2);
/// 서비스를 광고하지 않는 기종은 이름으로 찾는다 (기종-일련번호)
const NAME_LETTERS: &str = "BCDEHMN";
const FIND_TIMEOUT: Duration = Duration::from_secs(8);
const CONNECT_TIMEOUT: Duration = Duration::from_secs(10);
const POLL: Duration = Duration::from_millis(250);

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Found {
    pub id: String,
    pub name: String,
}

/// 화면으로 보내는 소식
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "data", rename_all = "camelCase")]
pub enum Event {
    Data(Vec<u8>),
    Closed,
}

struct Link {
    peripheral: Peripheral,
    channel: Characteristic,
    pump: JoinHandle<()>,
}

#[derive(Default)]
pub struct Ble {
    adapter: Mutex<Option<Adapter>>,
    links: Mutex<HashMap<String, Link>>,
}

fn fail(what: &str, e: impl std::fmt::Display) -> String {
    format!("{what}: {e}")
}

/// 님봇으로 보이는 이름인지. 예: B21S-A1B2C3D4E5
pub fn looks_like_niimbot(name: &str) -> bool {
    let Some((model, serial)) = name.split_once(['-', '_']) else {
        return false;
    };
    let ok = |s: &str| {
        !s.is_empty()
            && s.chars()
                .all(|c| c.is_ascii_uppercase() || c.is_ascii_digit())
    };
    ok(model) && ok(serial) && model.starts_with(|c: char| NAME_LETTERS.contains(c))
}

impl Ble {
    async fn adapter(&self) -> Result<Adapter, String> {
        let mut slot = self.adapter.lock().await;
        if let Some(adapter) = slot.as_ref() {
            return Ok(adapter.clone());
        }
        let manager = Manager::new()
            .await
            .map_err(|e| fail("블루투스를 쓸 수 없습니다", e))?;
        let adapter = manager
            .adapters()
            .await
            .map_err(|e| fail("블루투스를 쓸 수 없습니다", e))?
            .into_iter()
            .next()
            .ok_or("이 컴퓨터에서 블루투스 장치를 찾지 못했습니다.")?;
        *slot = Some(adapter.clone());
        Ok(adapter)
    }

    /// 주변의 님봇 프린터를 찾는다
    pub async fn scan(&self, wait: Duration) -> Result<Vec<Found>, String> {
        let adapter = self.adapter().await?;
        adapter
            .start_scan(ScanFilter::default())
            .await
            .map_err(|e| fail("블루투스가 꺼져 있거나 권한이 없습니다", e))?;
        sleep(wait).await;
        let peripherals = adapter.peripherals().await;
        let _ = adapter.stop_scan().await;
        let mut found = Vec::new();
        for peripheral in peripherals.map_err(|e| fail("주변 기기를 읽지 못했습니다", e))?
        {
            let Ok(Some(props)) = peripheral.properties().await else {
                continue;
            };
            let Some(name) = props.local_name else {
                continue;
            };
            if props.services.contains(&NIIMBOT_SERVICE) || looks_like_niimbot(&name) {
                found.push(Found {
                    id: peripheral.id().to_string(),
                    name,
                });
            }
        }
        found.sort_by(|a, b| a.name.cmp(&b.name));
        found.dedup();
        Ok(found)
    }

    /// 전에 고른 기기를 다시 찾는다. 운영체제가 기억하지 못하면 잠깐 둘러본다
    async fn find(&self, adapter: &Adapter, id: &str) -> Result<Peripheral, String> {
        let known = |list: Vec<Peripheral>| list.into_iter().find(|p| p.id().to_string() == id);
        if let Some(found) = adapter.peripherals().await.ok().and_then(known) {
            return Ok(found);
        }
        adapter
            .start_scan(ScanFilter::default())
            .await
            .map_err(|e| fail("블루투스가 꺼져 있거나 권한이 없습니다", e))?;
        let until = Instant::now() + FIND_TIMEOUT;
        let mut found = None;
        while found.is_none() && Instant::now() < until {
            sleep(POLL).await;
            found = adapter.peripherals().await.ok().and_then(known);
        }
        let _ = adapter.stop_scan().await;
        found.ok_or_else(|| {
            "프린터를 찾지 못했습니다. 켜져 있고 가까이 있는지 확인해 주세요.".into()
        })
    }

    /// 붙이고 받은 바이트를 send로 넘긴다. 끊기면 Closed를 한 번 보낸다
    pub async fn connect(
        &self,
        id: &str,
        send: impl Fn(Event) + Send + Sync + 'static,
    ) -> Result<(), String> {
        self.disconnect(id).await;
        let adapter = self.adapter().await?;
        let peripheral = self.find(&adapter, id).await?;
        let opened = async {
            peripheral
                .connect()
                .await
                .map_err(|e| fail("프린터에 연결하지 못했습니다", e))?;
            peripheral
                .discover_services()
                .await
                .map_err(|e| fail("프린터의 기능을 읽지 못했습니다", e))?;
            let wanted = CharPropFlags::NOTIFY | CharPropFlags::WRITE_WITHOUT_RESPONSE;
            // 조건에 맞는 통로가 여럿인 기종이 있다. 님봇 서비스의 것을 먼저 고른다
            let channel = peripheral
                .characteristics()
                .into_iter()
                .filter(|c| c.properties.contains(wanted))
                .min_by_key(|c| c.service_uuid != NIIMBOT_SERVICE)
                .ok_or("님봇 프린터가 아니거나 지원하지 않는 기종입니다.")?;
            // 받을 준비를 한 뒤에 알림을 켠다. 순서가 바뀌면 첫 응답을 놓친다
            let data = peripheral
                .notifications()
                .await
                .map_err(|e| fail("프린터의 응답을 받지 못합니다", e))?;
            let events = adapter
                .events()
                .await
                .map_err(|e| fail("프린터의 응답을 받지 못합니다", e))?;
            peripheral
                .subscribe(&channel)
                .await
                .map_err(|e| fail("프린터의 응답을 받지 못합니다", e))?;
            Ok::<_, String>((channel, data, events))
        };
        let (channel, mut data, mut events) = match timeout(CONNECT_TIMEOUT, opened).await {
            Ok(Ok(opened)) => opened,
            Ok(Err(e)) => {
                let _ = peripheral.disconnect().await;
                return Err(e);
            }
            Err(_) => {
                let _ = peripheral.disconnect().await;
                return Err("프린터가 응답하지 않습니다.".into());
            }
        };
        let (uuid, me) = (channel.uuid, peripheral.id());
        let pump = tokio::spawn(async move {
            loop {
                tokio::select! {
                    packet = data.next() => match packet {
                        Some(packet) if packet.uuid == uuid => send(Event::Data(packet.value)),
                        Some(_) => {}
                        None => break,
                    },
                    event = events.next() => match event {
                        Some(CentralEvent::DeviceDisconnected(gone)) if gone == me => break,
                        Some(_) => {}
                        None => break,
                    },
                }
            }
            send(Event::Closed);
        });
        self.links.lock().await.insert(
            id.to_owned(),
            Link {
                peripheral,
                channel,
                pump,
            },
        );
        Ok(())
    }

    pub async fn write(&self, id: &str, data: &[u8]) -> Result<(), String> {
        let (peripheral, channel) = {
            let links = self.links.lock().await;
            let link = links.get(id).ok_or("프린터와 연결이 끊겼습니다.")?;
            (link.peripheral.clone(), link.channel.clone())
        };
        peripheral
            .write(&channel, data, WriteType::WithoutResponse)
            .await
            .map_err(|e| fail("프린터로 보내지 못했습니다", e))
    }

    /// 붙어 있지 않아도 성공이다
    pub async fn disconnect(&self, id: &str) {
        let link = self.links.lock().await.remove(id);
        if let Some(link) = link {
            link.pump.abort();
            let _ = link.peripheral.disconnect().await;
        }
    }

    /// 창이 닫힐 때. 붙여 둔 채로 두면 다른 기기가 프린터에 못 붙는다
    pub async fn disconnect_all(&self) {
        let links: Vec<Link> = self.links.lock().await.drain().map(|(_, l)| l).collect();
        for link in links {
            link.pump.abort();
            let _ = link.peripheral.disconnect().await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn 님봇_이름을_알아본다() {
        assert!(looks_like_niimbot("B21S-A1B2C3D4E5"));
        assert!(looks_like_niimbot("D110_0123456789"));
        assert!(!looks_like_niimbot("Bose QC45"));
        assert!(
            !looks_like_niimbot("MacBook-Pro"),
            "님봇 이름에는 소문자 섞인 낱말이 없다"
        );
        assert!(!looks_like_niimbot("X1-AAAA"));
        assert!(!looks_like_niimbot("B21S"));
    }
}

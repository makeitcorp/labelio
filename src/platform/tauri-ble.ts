// Rust의 블루투스 통로(src-tauri/src/ble.rs)를 브라우저의 블루투스 장치처럼 보이게 감싼다.
// 님봇 라이브러리가 브라우저용 연결을 그대로 쓸 수 있게 하려는 것이라, 라이브러리가 쓰는 부분만 흉내 낸다
import { Channel, invoke } from "@tauri-apps/api/core";
import type { BleCharacteristic, BleDevice } from "./web/device-types";

type BleEvent = { type: "data"; data: number[] } | { type: "closed" };

export interface FoundDevice {
  id: string;
  name: string;
}

export const scanBle = (waitMs = 3000) => invoke<FoundDevice[]>("ble_scan", { waitMs });

class Pipe extends EventTarget implements BleCharacteristic {
  uuid = "labelio-ble";
  value?: DataView;
  properties = { write: false, writeWithoutResponse: true, notify: true, indicate: false };
  constructor(private readonly id: string) {
    super();
  }
  private send(data: BufferSource) {
    const bytes = ArrayBuffer.isView(data)
      ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength)
      : new Uint8Array(data);
    return invoke<void>("ble_write", { id: this.id, data: Array.from(bytes) });
  }
  writeValueWithResponse = (data: BufferSource) => this.send(data);
  writeValueWithoutResponse = (data: BufferSource) => this.send(data);
  // 알림은 Rust가 붙일 때 이미 켰다
  startNotifications = async () => undefined;
}

class Device extends EventTarget implements BleDevice {
  private readonly pipe: Pipe;
  /** 끊는 중이면 끝난 뒤에 붙는다. 늦게 닿은 끊기가 새 연결을 끊지 않게 한다 */
  private closing: Promise<unknown> = Promise.resolve();
  /** 지난 연결의 소식이 지금 연결에 섞이지 않게 센다 */
  private turn = 0;

  constructor(
    readonly id: string,
    readonly name?: string,
  ) {
    super();
    this.pipe = new Pipe(id);
  }

  private closed() {
    if (!this.gatt.connected) return;
    this.gatt.connected = false;
    this.dispatchEvent(new Event("gattserverdisconnected"));
  }

  gatt = {
    connected: false,
    connect: async () => {
      await this.closing;
      const turn = ++this.turn;
      const events = new Channel<BleEvent>();
      events.onmessage = (event) => {
        if (turn !== this.turn) return;
        if (event.type === "closed") return this.closed();
        this.pipe.value = new DataView(Uint8Array.from(event.data).buffer);
        this.pipe.dispatchEvent(new Event("characteristicvaluechanged"));
      };
      await invoke("ble_connect", { id: this.id, onEvent: events });
      this.gatt.connected = true;
      return this.gatt;
    },
    disconnect: () => {
      this.turn++;
      this.closing = invoke("ble_disconnect", { id: this.id }).catch(() => {});
      this.closed();
    },
    getPrimaryServices: async () => [
      { uuid: "labelio-ble-service", getCharacteristics: async () => [this.pipe as BleCharacteristic] },
    ],
  };
}

const devices = new Map<string, Device>();

/** 같은 기기에는 늘 같은 객체를 준다. 붙여 둔 연결을 이 객체로 찾기 때문이다 */
export function bleDevice(id: string): BleDevice {
  let device = devices.get(id);
  if (!device) {
    device = new Device(id);
    devices.set(id, device);
  }
  return device;
}

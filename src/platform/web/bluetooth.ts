// BLE로 직렬 통신을 흉내 내는 프린터. 표준이 없어 널리 쓰이는 서비스를 차례로 찾는다
import { Inbox, inChunks, pickError, type Connection, type WebTransport } from "./connection";
import type { BleCharacteristic, BleDevice, BluetoothApi } from "./device-types";
import { NIIMBOT_BLUETOOTH, NIIMBOT_ID } from "./niimbot-info";

const short = (id: string) => `0000${id}-0000-1000-8000-00805f9b34fb`;

/** write는 서비스 안에 쓰기 특성이 여럿일 때만 적는다 */
const SERVICES: { uuid: string; write?: string }[] = [
  // Zebra Link-OS. 제조사 문서 "AppNote-BlueToothLE"
  { uuid: "38eb4a80-c570-11e3-9507-0002a5d5c51b", write: "38eb4a82-c570-11e3-9507-0002a5d5c51b" },
  // Microchip(ISSC) Transparent UART
  { uuid: "49535343-fe7d-4ae5-8fa9-9fafd205e455", write: "49535343-8841-43f4-a8d4-ecbe34729bb3" },
  // Nordic UART
  { uuid: "6e400001-b5a3-f393-e0a9-e50e24dcca9e" },
  // 중국산 블루투스 모듈에 흔한 것들
  { uuid: short("ff00") },
  { uuid: short("ffe0") },
  { uuid: short("18f0") },
];

/** 요즘 기기가 협상하는 MTU(185 이상)에 한 번에 들어가는 크기 */
const CHUNK = 180;

async function findChannel(device: BleDevice) {
  const server = await device.gatt!.connect();
  const services = await server.getPrimaryServices();
  for (const known of SERVICES) {
    const service = services.find((s) => s.uuid === known.uuid);
    if (!service) continue;
    const all = await service.getCharacteristics();
    const write = all.find(
      (c) =>
        (!known.write || c.uuid === known.write) &&
        (c.properties.write || c.properties.writeWithoutResponse),
    );
    const reply = all.find((c) => c.properties.notify || c.properties.indicate);
    if (write) return { write, reply };
  }
  throw new Error("이 기기에서 프린터로 보낼 통로를 찾지 못했습니다. 지원하지 않는 블루투스 프린터입니다.");
}

async function open(device: BleDevice): Promise<Connection> {
  if (!device.gatt) throw new Error("이 기기는 저전력 블루투스(BLE)를 지원하지 않습니다.");
  const inbox = new Inbox();
  const onGone = () => inbox.end();
  const onValue = (e: Event) => {
    const { value } = e.target as unknown as BleCharacteristic;
    if (value) inbox.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength).slice());
  };
  let reply: BleCharacteristic | undefined;
  const close = async () => {
    reply?.removeEventListener("characteristicvaluechanged", onValue);
    device.removeEventListener("gattserverdisconnected", onGone);
    if (device.gatt?.connected) device.gatt.disconnect();
    inbox.end();
  };
  device.addEventListener("gattserverdisconnected", onGone);
  try {
    const channel = await findChannel(device);
    const { write } = channel;
    reply = channel.reply;
    reply?.addEventListener("characteristicvaluechanged", onValue);
    await reply?.startNotifications();
    return {
      // 응답을 받는 쓰기가 되면 그쪽을 쓴다. 프린터가 느릴 때 데이터가 사라지지 않는다
      write: (data) =>
        inChunks(data, CHUNK, (chunk) =>
          write.properties.write
            ? write.writeValueWithResponse(chunk)
            : write.writeValueWithoutResponse(chunk),
        ),
      read: (ms) => inbox.read(ms),
      close,
      abort: close,
    };
  } catch (e) {
    await close();
    throw e;
  }
}

export const bluetoothTransport = (api: BluetoothApi): WebTransport<BleDevice> => ({
  info: {
    id: "web-bluetooth",
    name: "블루투스",
    bidirectional: true,
    fields: [],
    note: "저장하면 브라우저가 기기 선택 창을 띄웁니다. 저전력 블루투스(BLE) 프린터만 됩니다. 실제 프린터로 시험하지 않은 연결입니다.",
  },
  request: (language) =>
    api
      .requestDevice(
        language === NIIMBOT_ID
          ? NIIMBOT_BLUETOOTH
          : { acceptAllDevices: true, optionalServices: SERVICES.map((s) => s.uuid) },
      )
      .catch((e: unknown) => {
        throw pickError(e);
      }),
  restore: async ({ id }) =>
    (await api.getDevices?.().catch(() => []))?.find((d) => d.id === id) ?? null,
  describe: (d) => ({ id: d.id, name: d.name ?? null }),
  open,
});

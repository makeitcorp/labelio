import type { FieldDef } from "@/ipc/commands";
import { Inbox, pickError, within, type Connection, type SavedDevice, type WebTransport } from "./connection";
import type { SerialApi, SerialPortLike } from "./device-types";

const RATES = ["9600", "19200", "38400", "57600", "115200"];

const BAUD_RATE: FieldDef = {
  key: "baudRate",
  label: "통신 속도",
  kind: "select",
  required: true,
  default: "9600",
  placeholder: null,
  min: null,
  max: null,
  choices: RATES.map((value) => ({ value, label: value })),
};

async function open(port: SerialPortLike, baudRate: number): Promise<Connection> {
  await port.open({ baudRate });
  const inbox = new Inbox();
  const reader = port.readable?.getReader();
  const writer = port.writable?.getWriter();
  if (!writer) {
    reader?.releaseLock();
    await port.close();
    throw new Error("이 포트에는 데이터를 보낼 수 없습니다.");
  }
  void (async () => {
    try {
      for (;;) {
        const { value, done } = (await reader?.read()) ?? { value: undefined, done: true };
        if (value) inbox.push(value);
        if (done) break;
      }
    } catch {
      // 케이블이 빠진 것. 쓰는 쪽에서 오류가 난다
    } finally {
      inbox.end();
    }
  })();
  const release = async () => {
    await reader?.cancel().catch(() => {});
    reader?.releaseLock();
    writer.releaseLock();
    await port.close();
  };
  return {
    write: (data) => within(writer.write(data)),
    read: (ms) => inbox.read(ms),
    close: async () => {
      await within(writer.close());
      await release();
    },
    abort: async () => {
      await within((async () => {
        await writer.abort().catch(() => {});
        await release();
      })(), 2_000).catch(() => {});
    },
  };
}

export const serialTransport = (api: SerialApi): WebTransport<SerialPortLike> => ({
  info: {
    id: "web-serial",
    name: "시리얼 포트",
    bidirectional: true,
    fields: [BAUD_RATE],
    note: "저장하면 브라우저가 포트 선택 창을 띄웁니다. 실제 프린터로 시험하지 않은 연결입니다.",
  },
  request: () =>
    api.requestPort().catch((e: unknown) => {
      throw pickError(e);
    }),
  // 포트에는 고유 번호가 없다. 같은 종류가 둘이면 엉뚱한 프린터로 갈 수 있어 다시 고르게 한다
  restore: async (saved) => {
    const same = (await api.getPorts()).filter((p) => {
      const now = describe(p);
      return Object.keys(now).every((k) => now[k] === saved[k]);
    });
    return same.length === 1 ? same[0] : null;
  },
  describe,
  open: (port, values) => open(port, Number(values.baudRate) || 9600),
});

const describe = (p: SerialPortLike): SavedDevice => {
  const info = p.getInfo();
  return {
    vendorId: info.usbVendorId ?? null,
    productId: info.usbProductId ?? null,
    service: info.bluetoothServiceClassId ?? null,
  };
};

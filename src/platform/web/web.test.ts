// 장치는 전부 가짜다. 실제 프린터로 아무것도 보내지 않는다
import { NiimbotPacket, ResponseCommandId } from "@mmote/niimbluelib";
import * as niimbluelib from "@mmote/niimbluelib";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { LanguageInfo, PrinterProfile } from "@/ipc/commands";
import { bluetoothTransport } from "./bluetooth";
import type { Connection } from "./connection";
import type {
  BleCharacteristic,
  BleDevice,
  DeviceApis,
  SerialPortLike,
  UsbDevice,
} from "./device-types";
import { disconnectNiimbot, encodeBits, printNiimbot, readNiimbotRoll, shiftBits, trimBits } from "./niimbot";
import { webPrinters } from "./printers";
import { serialTransport } from "./serial";
import { usbTransport } from "./usb";
import type { Wasm } from "./wasm";

const bytes = (...n: number[]) => Uint8Array.from(n);
const FILE = { name: "" };

class FakeCharacteristic extends EventTarget implements BleCharacteristic {
  value?: DataView;
  sent: Uint8Array[] = [];
  onSend: (data: Uint8Array) => void = () => {};
  constructor(
    public uuid: string,
    private can: Partial<BleCharacteristic["properties"]>,
  ) {
    super();
  }
  get properties() {
    return { write: false, writeWithoutResponse: false, notify: false, indicate: false, ...this.can };
  }
  private async send(data: BufferSource) {
    const copy = new Uint8Array(data as ArrayBuffer).slice();
    this.sent.push(copy);
    this.onSend(copy);
  }
  writeValueWithResponse = (data: BufferSource) => this.send(data);
  writeValueWithoutResponse = (data: BufferSource) => this.send(data);
  startNotifications = async () => this;
  reply(data: Uint8Array) {
    this.value = new DataView(data.slice().buffer);
    this.dispatchEvent(new Event("characteristicvaluechanged"));
  }
}

function fakeBle(service: string, characteristics: FakeCharacteristic[]) {
  const device = new EventTarget() as BleDevice;
  device.id = "ble-1";
  device.name = "예시";
  const gatt = {
    connected: false,
    connect: async () => {
      gatt.connected = true;
      return {
        disconnect: () => gatt.disconnect(),
        getPrimaryServices: async () => [{ uuid: service, getCharacteristics: async () => characteristics }],
      };
    },
    disconnect: () => {
      gatt.connected = false;
      device.dispatchEvent(new Event("gattserverdisconnected"));
    },
  };
  device.gatt = gatt;
  return { device, gatt };
}

const total = (chunks: Uint8Array[]) => chunks.flatMap((c) => [...c]);
const long = Uint8Array.from({ length: 1000 }, (_, i) => i & 0xff);

async function talk(conn: Connection, reply: () => void) {
  await conn.write(long);
  expect(await conn.read(5)).toBeNull();
  const waiting = conn.read(1000);
  reply();
  expect(await waiting).toEqual(bytes(1, 2));
}

describe("연결", () => {
  it("블루투스: Zebra의 쓰기 특성으로 나눠 보내고 응답을 읽는다", async () => {
    const from = new FakeCharacteristic("38eb4a81-c570-11e3-9507-0002a5d5c51b", { indicate: true });
    const to = new FakeCharacteristic("38eb4a82-c570-11e3-9507-0002a5d5c51b", { write: true });
    const { device, gatt } = fakeBle("38eb4a80-c570-11e3-9507-0002a5d5c51b", [from, to]);
    const conn = await bluetoothTransport({ requestDevice: async () => device }).open(device, {}, FILE);
    await talk(conn, () => from.reply(bytes(1, 2)));
    expect(total(to.sent)).toEqual([...long]);
    expect(Math.max(...to.sent.map((c) => c.length))).toBeLessThanOrEqual(180);
    await conn.close();
    expect(gatt.connected).toBe(false);
    expect(await conn.read(5)).toEqual(bytes());
  });

  it("블루투스: 모르는 기기면 연결을 끊고 알린다", async () => {
    const { device, gatt } = fakeBle("0000180f-0000-1000-8000-00805f9b34fb", []);
    const transport = bluetoothTransport({ requestDevice: async () => device });
    await expect(transport.open(device, {}, FILE)).rejects.toThrow("통로를 찾지 못했습니다");
    expect(gatt.connected).toBe(false);
  });

  it("시리얼: 고른 속도로 열고, 다 보낸 뒤 닫는다", async () => {
    const sent: Uint8Array[] = [];
    let reply!: ReadableStreamDefaultController<Uint8Array>;
    const port = {
      readable: new ReadableStream<Uint8Array>({ start: (c) => void (reply = c) }),
      writable: new WritableStream<Uint8Array>({ write: (c) => void sent.push(c) }),
      open: vi.fn(async () => {}),
      close: vi.fn(async () => {}),
      getInfo: () => ({ usbVendorId: 1, usbProductId: 2 }),
    } as unknown as SerialPortLike;
    const transport = serialTransport({ requestPort: async () => port, getPorts: async () => [port] });
    const conn = await transport.open(port, { baudRate: "115200" }, FILE);
    expect(port.open).toHaveBeenCalledWith({ baudRate: 115200 });
    await talk(conn, () => reply.enqueue(bytes(1, 2)));
    expect(total(sent)).toEqual([...long]);
    await conn.close();
    expect(port.close).toHaveBeenCalledTimes(1);
    expect(port.readable!.locked).toBe(false);
    expect(await transport.restore(transport.describe(port))).toBe(port);
  });

  it("시리얼: 같은 종류의 포트가 둘이면 추측하지 않고 다시 고르게 한다", async () => {
    const port = { getInfo: () => ({ usbVendorId: 1, usbProductId: 2 }) } as SerialPortLike;
    const transport = serialTransport({ requestPort: async () => port, getPorts: async () => [port, port] });
    expect(await transport.restore(transport.describe(port))).toBeNull();
  });

  const fakeUsb = () => {
    const sent: Uint8Array[] = [];
    let answer!: (data: Uint8Array) => void;
    const device = {
      vendorId: 1,
      productId: 2,
      opened: false,
      configuration: null,
      open: async () => {},
      close: vi.fn(async () => {}),
      selectConfiguration: async () => {
        const endpoint = (endpointNumber: number, direction: string) => ({ endpointNumber, direction, type: "bulk" });
        device.configuration = {
          interfaces: [
            { interfaceNumber: 0, alternates: [{ alternateSetting: 0, interfaceClass: 3, endpoints: [endpoint(9, "out")] }] },
            { interfaceNumber: 1, alternates: [{ alternateSetting: 0, interfaceClass: 7, endpoints: [endpoint(1, "out"), endpoint(2, "in")] }] },
          ],
        } as UsbDevice["configuration"];
      },
      claimInterface: vi.fn(async () => {}),
      selectAlternateInterface: async () => {},
      transferOut: vi.fn(async (_: number, data: Uint8Array) => {
        sent.push(data);
        return { status: "ok", bytesWritten: data.length };
      }),
      transferIn: () =>
        new Promise((resolve) => {
          answer = (data) => resolve({ status: "ok", data: new DataView(data.buffer as ArrayBuffer) });
        }),
    } as unknown as UsbDevice;
    return { device, sent, answer: (data: Uint8Array) => answer(data) };
  };
  const usb = (device: UsbDevice) =>
    usbTransport({ requestDevice: async () => device, getDevices: async () => [device] });

  it("USB: 프린터 인터페이스만 잡아 보낸다", async () => {
    const { device, sent, answer } = fakeUsb();
    const conn = await usb(device).open(device, {}, FILE);
    expect(device.claimInterface).toHaveBeenCalledWith(1);
    await talk(conn, () => answer(bytes(1, 2)));
    expect(total(sent)).toEqual([...long]);
    expect(vi.mocked(device.transferOut).mock.calls[0][0]).toBe(1);
    await conn.close();
    expect(device.close).toHaveBeenCalled();
  });

  it("USB: 운영체제가 쓰고 있으면 이유를 알린다", async () => {
    const { device } = fakeUsb();
    device.open = async () => {
      throw new DOMException("Access denied.", "SecurityError");
    };
    await expect(usb(device).open(device, {}, FILE)).rejects.toThrow("운영체제의 프린터 드라이버");
  });
});

describe("님봇", () => {
  // 3 x 2 그림: 왼쪽 위와 오른쪽 아래가 검정
  const bits = { width: 3, height: 2, data: bytes(0b1000_0000, 0b0010_0000) };

  it("위로 나오는 기종은 그대로, 옆으로 나오는 기종은 시계 방향으로 돌린다", () => {
    const top = encodeBits(niimbluelib, bits, "top");
    expect([top.cols, top.rows]).toEqual([8, 2]);
    expect(top.rowsData.map((r) => [...(r.rowDataBlack ?? [])])).toEqual([[0b1000_0000], [0b0010_0000]]);

    const left = encodeBits(niimbluelib, bits, "left");
    expect([left.cols, left.rows]).toEqual([8, 3]);
    // 왼쪽 위 점은 첫 줄 오른쪽으로, 오른쪽 아래 점은 마지막 줄 왼쪽으로 간다
    expect(left.rowsData.map((r) => [...(r.rowDataBlack ?? [])])).toEqual([[0b0100_0000], [], [0b1000_0000]]);
  });

  /** 라이브러리의 진짜 블루투스 클라이언트와 대화하는 가짜 B1 (모델 번호 4096, 203dpi) */
  function fakeB1({ stuck = false, error = 0, model = [0x10, 0x00] } = {}) {
    const channel = new FakeCharacteristic("bef8d6c9-9c21-4c9e-b632-bd58c1009f9f", {
      notify: true,
      writeWithoutResponse: true,
    });
    const commands: number[] = [];
    /** 장마다 프린터에 알린 크기 [줄 수, 줄당 도트] */
    const sizes: number[][] = [];
    let pages = 0;
    const answer = (id: number, ...data: number[]) =>
      setTimeout(() => channel.reply(new NiimbotPacket(id, data).toBytes()), 0);
    channel.onSend = (raw) => {
      const at = raw[0] === 0x03 ? 1 : 0;
      const command = raw[at + 2];
      const data = [...raw.slice(at + 4, at + 4 + raw[at + 3])];
      commands.push(command);
      if (command === 0xc1) return answer(ResponseCommandId.In_Connect, 1);
      if (command === 0x40 && data[0] === 8) {
        return answer(ResponseCommandId.In_PrinterInfoPrinterCode, ...model);
      }
      if (command === 0x13) sizes.push([data[0] * 256 + data[1], data[2] * 256 + data[3]]);
      if (command === 0x13) pages += data[4] * 256 + data[5];
      if (command === 0xa3) {
        const done = stuck ? 0 : pages;
        return answer(ResponseCommandId.In_PrintStatus, done >> 8, done & 255, 100, 100, 0, 0, error, 0, 0, 0);
      }
      const ids = niimbluelib.commandsMap[command as keyof typeof niimbluelib.commandsMap];
      // 인쇄와 상관없는 질문에는 모른다고 답한다
      if (!ids?.length) return;
      if ([0x21, 0x23, 0x01, 0x03, 0x13, 0xe3, 0xf3].includes(command)) return answer(ids[0], 1);
      answer(ResponseCommandId.In_NotSupported, 0);
    };
    const { device, gatt } = fakeBle("e7810a71-73ae-499d-8c15-faa9aef0c3f2", [channel]);
    /** 같은 프린터를 USB 시리얼로 붙인 것 */
    const serialPort = () => {
      let toApp!: ReadableStreamDefaultController<Uint8Array>;
      const port = Object.assign(new EventTarget(), {
        readable: new ReadableStream<Uint8Array>({ start: (c) => void (toApp = c) }),
        writable: new WritableStream<Uint8Array>({ write: (c) => channel.onSend(c) }),
        open: vi.fn(async () => {}),
        close: vi.fn(async () => {}),
        getInfo: () => ({}),
      });
      channel.addEventListener("characteristicvaluechanged", () =>
        toApp.enqueue(new Uint8Array(channel.value!.buffer as ArrayBuffer)),
      );
      return port;
    };
    return { device, gatt, commands, sizes, serialPort };
  }
  const job = (device: unknown) => ({
    kind: "web-bluetooth",
    device,
    dpi: 203,
    pages: [{ bits, copies: 2 }, { bits, copies: 1 }],
  });

  beforeEach(() => {
    for (const m of ["log", "warn", "info", "error"] as const) vi.spyOn(console, m).mockImplementation(() => {});
  });
  afterEach(() => vi.restoreAllMocks());

  it("인쇄 폭을 넘는 라벨은 가운데만 남긴다", () => {
    // 12도트 폭 두 줄: 첫 줄은 왼쪽 끝과 오른쪽 끝, 둘째 줄은 5번째 점
    const wide = { width: 12, height: 2, data: bytes(0b10000000, 0b00010000, 0b00001000, 0) };
    expect(trimBits(wide, 8, false)).toEqual({ width: 8, height: 2, data: bytes(0, 0b00100000) });
    const tall = { width: 8, height: 4, data: bytes(1, 2, 3, 4) };
    expect(trimBits(tall, 2, true)).toEqual({ width: 8, height: 2, data: bytes(2, 3) });
  });

  it("좌우 보정은 크기를 그대로 두고 밀며, 밀려난 곳은 흰색이다", () => {
    // 12도트 폭: 왼쪽 끝, 8번째, 오른쪽 끝 점
    const wide = { width: 12, height: 1, data: bytes(0b10000001, 0b00010000) };
    expect(shiftBits(wide, 0, false)).toEqual(wide);
    expect(shiftBits(wide, 2, false)).toEqual({ ...wide, data: bytes(0b00100000, 0b01000000) });
    expect(shiftBits(wide, -2, false)).toEqual({ ...wide, data: bytes(0b00000100, 0b01000000) });
    expect(shiftBits(wide, 24, false)).toEqual({ ...wide, data: bytes(0, 0) });
    expect(shiftBits(wide, -24, false)).toEqual({ ...wide, data: bytes(0, 0) });

    const tall = { width: 8, height: 4, data: bytes(1, 2, 3, 4) };
    expect(shiftBits(tall, 1, true)).toEqual({ ...tall, data: bytes(2, 3, 4, 0) });
    expect(shiftBits(tall, -1, true)).toEqual({ ...tall, data: bytes(0, 1, 2, 3) });
    expect(shiftBits(tall, 24, true)).toEqual({ ...tall, data: bytes(0, 0, 0, 0) });
  });

  it("옆으로 나오는 기종도 +면 인쇄 머리의 오른쪽으로 민다", () => {
    const dot = { width: 8, height: 8, data: bytes(0, 0, 0, 0b1000_0000, 0, 0, 0, 0) };
    const column = (dots: number) => {
      const [row] = encodeBits(niimbluelib, shiftBits(dot, dots, true), "left").rowsData;
      return Math.clz32(row.rowDataBlack![0]) - 24;
    };
    expect([column(0), column(2), column(-2)]).toEqual([4, 6, 2]);
  });

  it("두 장을 장수만큼 보내고 마무리한 뒤 붙여 둔다", async () => {
    const { device, gatt, commands } = fakeB1();
    await printNiimbot(job(device));
    expect(commands.filter((c) => c === 0x03)).toHaveLength(2);
    expect(commands.filter((c) => c === 0xe3)).toHaveLength(2);
    expect(commands[commands.length - 1]).toBe(0xf3);
    // 붙였다 끊기를 되풀이하지 않는다. 같은 연결로 롤도 읽는다
    expect(gatt.connected).toBe(true);
    const connects = commands.filter((c) => c === 0xc1).length;
    await readNiimbotRoll("web-bluetooth", device);
    expect(commands.filter((c) => c === 0xc1)).toHaveLength(connects);
    await disconnectNiimbot();
    expect(gatt.connected).toBe(false);
  }, 15_000);

  it("시리얼로도 같은 순서로 인쇄하고 포트를 닫는다", async () => {
    const { serialPort, commands } = fakeB1();
    const port = serialPort();
    await printNiimbot({ ...job(port), kind: "web-serial" });
    expect(commands.filter((c) => c === 0xe3)).toHaveLength(2);
    expect(commands[commands.length - 1]).toBe(0xf3);
    expect(port.close).toHaveBeenCalledTimes(1);
  }, 15_000);

  it("300dpi에 옆으로 나오는 기종(D11_H)은 돌린 크기로 보낸다", async () => {
    const { device, sizes } = fakeB1({ model: [0x02, 0x10] });
    await printNiimbot({ ...job(device), dpi: 300 });
    expect(sizes).toEqual([[3, 8], [3, 8]]);
  }, 15_000);

  it("기종, 해상도, 농도, 용지가 맞지 않으면 인쇄를 시작하지 않는다", async () => {
    const cases: [object, object, string][] = [
      [{ model: [0x1b, 0x01] }, {}, "지원하지 않는 님봇 기종"],
      [{}, { dpi: 300 }, "203dpi"],
      [{}, { media: { density: 9 } }, "농도"],
      [{}, { media: { kind: "continuous" } }, "이어진 용지"],
    ];
    for (const [printer, change, message] of cases) {
      const { device, gatt, commands } = fakeB1(printer);
      await expect(printNiimbot({ ...job(device), ...change })).rejects.toThrow(message);
      expect(commands).not.toContain(0x01);
      expect(gatt.connected).toBe(false);
    }
  }, 15_000);

  it("프린터가 멈추거나 용지가 없으면 끝없이 기다리지 않고 알린다", async () => {
    const stuck = fakeB1({ stuck: true });
    await expect(printNiimbot(job(stuck.device), 1_000)).rejects.toThrow("프린터가 응답하지 않습니다");
    expect(stuck.gatt.connected).toBe(false);
    const empty = fakeB1({ error: 2 });
    await expect(printNiimbot(job(empty.device))).rejects.toThrow("용지가 없습니다");
  }, 15_000);
});

describe("프린터 등록과 인쇄", () => {
  const mono = { threshold: 128, dither: false };
  const page = { pngDataUrl: "", copies: 1 };
  const zpl = { id: "zpl", name: "ZPL", capabilities: {}, options: [] } as unknown as LanguageInfo;

  function setup(apis: DeviceApis = {}, store = new Map<string, string>()) {
    const session = {
      steps: 0,
      next: (received?: Uint8Array | null) =>
        session.steps++ === 0
          ? { write: bytes(63), timeoutMs: 100, status: null }
          : { write: bytes(), timeoutMs: null, status: { online: true, message: String(received) } },
      free: vi.fn(),
    };
    const wasm = {
      listLanguages: () => [zpl],
      checkLanguage: (s: object) => s,
      encode: () => ({ chunks: [bytes(1, 2), bytes(3)], extension: "zpl", sent: 2 }),
      monoBits: () => ({ width: 8, height: 1, data: bytes(255) }),
      startStatus: () => ((session.steps = 0), session),
    } as unknown as Wasm;
    const printNiimbot = vi.fn(async () => {});
    const printers = webPrinters({
      wasm: async () => wasm,
      apis,
      storage: () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, v) }),
      printNiimbot,
      readNiimbotRoll: async () => null,
    });
    return { printers, store, session, printNiimbot };
  }
  const profile = (kind: string, language = "zpl"): PrinterProfile => ({
    id: "",
    name: "예시",
    language,
    transport: { kind },
    dpi: 203,
  });
  const ble = () => {
    const from = new FakeCharacteristic("38eb4a81-c570-11e3-9507-0002a5d5c51b", { indicate: true });
    const to = new FakeCharacteristic("38eb4a82-c570-11e3-9507-0002a5d5c51b", { write: true });
    const { device } = fakeBle("38eb4a80-c570-11e3-9507-0002a5d5c51b", [from, to]);
    return { device, from, to, requestDevice: vi.fn(async () => device) };
  };

  it("브라우저가 할 수 있는 연결만 보여 준다", async () => {
    const none = await setup().printers.listDrivers();
    expect(none.transports.map((t) => t.id)).toEqual(["download"]);
    expect(none.transports[0].note).toContain("이 브라우저에서는 프린터 연결을 쓸 수 없습니다");
    expect(none.languages.map((l) => l.id)).toEqual(["zpl"]);

    const some = await setup({ bluetooth: { requestDevice: ble().requestDevice } }).printers.listDrivers();
    expect(some.transports.map((t) => t.id)).toEqual(["web-bluetooth", "download"]);
    expect(some.languages.map((l) => l.id)).toEqual(["zpl", "niimbot"]);
  });

  it("저장할 때 기기를 고르고, 이름만 고치면 다시 묻지 않는다", async () => {
    const { requestDevice, to } = ble();
    const { printers } = setup({ bluetooth: { requestDevice } });
    const saved = await printers.savePrinter(profile("web-bluetooth"));
    await printers.savePrinter({ ...saved, name: "새 이름" });
    expect(requestDevice).toHaveBeenCalledTimes(1);
    expect((await printers.listPrinters()).map((p) => p.name)).toEqual(["새 이름"]);
    expect(await printers.printLabels(saved.id, [page], mono)).toEqual({ sent: 2 });
    expect(total(to.sent)).toEqual([1, 2, 3]);
    await printers.deletePrinter(saved.id);
    expect(await printers.listPrinters()).toEqual([]);
  });

  it("고르지 않고 닫으면 저장하지 않는다", async () => {
    const requestDevice = async () => {
      throw new DOMException("cancelled", "NotFoundError");
    };
    const { printers } = setup({ bluetooth: { requestDevice } });
    await expect(printers.savePrinter(profile("web-bluetooth"))).rejects.toThrow("고르지 않았습니다");
    expect(await printers.listPrinters()).toEqual([]);
  });

  it("다시 방문하면 상태를 물을 때는 창을 띄우지 않고, 인쇄할 때 다시 고른다", async () => {
    const store = new Map<string, string>();
    const { requestDevice, from, to } = ble();
    const apis = { bluetooth: { requestDevice } };
    const { id } = await setup(apis, store).printers.savePrinter(profile("web-bluetooth"));

    const { printers, session } = setup(apis, store);
    expect(await printers.printerStatus(id)).toMatchObject({ online: false });
    expect(requestDevice).toHaveBeenCalledTimes(1);
    await printers.printLabels(id, [page], mono);
    expect(requestDevice).toHaveBeenCalledTimes(2);

    to.onSend = () => setTimeout(() => from.reply(bytes(7)), 0);
    expect(await printers.printerStatus(id)).toMatchObject({ online: true, message: "7" });
    expect(session.free).toHaveBeenCalled();
  });

  it("보내다 끊기면 몇 번째 장인지 알린다", async () => {
    const { requestDevice, to, device } = ble();
    const { printers } = setup({ bluetooth: { requestDevice } });
    const { id } = await printers.savePrinter(profile("web-bluetooth"));
    to.onSend = (data) => {
      if (data[0] === 3) throw new Error("끊김");
    };
    await expect(printers.printLabels(id, [page], mono)).rejects.toThrow("2장 중 2번째 장을 보내다 실패했습니다: 끊김");
    expect(device.gatt!.connected).toBe(false);
  });

  it("님봇은 전용 어댑터로 보내고, 맞지 않는 연결은 거절한다", async () => {
    const { requestDevice, device } = ble();
    const { printers, printNiimbot } = setup({ bluetooth: { requestDevice } });
    await expect(printers.savePrinter(profile("download", "niimbot"))).rejects.toThrow("블루투스나 시리얼");
    const { id } = await printers.savePrinter(profile("web-bluetooth", "niimbot"));
    expect(await printers.printLabels(id, [{ ...page, copies: 3 }], mono)).toEqual({ sent: 3 });
    expect(printNiimbot).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "web-bluetooth", device, dpi: 203 }),
    );
    await expect(printers.printLabels(id, [{ ...page, copies: 1000 }], mono)).rejects.toThrow("1~999");
    await expect(printers.exportCommands({ printerId: id }, [page], mono)).rejects.toThrow("저장할 수 없습니다");
  });

  it("님봇의 좌우 보정은 정수로 읽어 범위 안에서 넘긴다", async () => {
    const { requestDevice } = ble();
    const { printers, printNiimbot } = setup({ bluetooth: { requestDevice } });
    const cases: [PrinterProfile["options"], number][] = [
      [undefined, 0],
      [{ offsetDots: -8 }, -8],
      [{ offsetDots: 3.7 }, 3],
      [{ offsetDots: 100 }, 24],
      [{ offsetDots: -100 }, -24],
      [{ offsetDots: "글자" }, 0],
    ];
    for (const [options, offsetDots] of cases) {
      const { id } = await printers.savePrinter({ ...profile("web-bluetooth", "niimbot"), options });
      await printers.printLabels(id, [page], mono);
      expect(printNiimbot).toHaveBeenLastCalledWith(expect.objectContaining({ offsetDots }));
    }
  });

  it("명령 파일은 조각을 이어 붙인다", async () => {
    const { printers } = setup();
    expect(await printers.exportCommands({ language: "zpl", dpi: 203 }, [page], mono)).toEqual({
      base64: btoa("\x01\x02\x03"),
      extension: "zpl",
    });
  });
});

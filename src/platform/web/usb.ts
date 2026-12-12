import { Inbox, inChunks, pickError, within, type Connection, type WebTransport } from "./connection";
import type { UsbApi, UsbDevice } from "./device-types";

const PRINTER_CLASS = 7;
const CHUNK = 16 * 1024;

function findInterface(device: UsbDevice) {
  for (const { interfaceNumber, alternates } of device.configuration?.interfaces ?? []) {
    for (const { alternateSetting, interfaceClass, endpoints } of alternates) {
      const bulk = (direction: "in" | "out") =>
        endpoints.find((e) => e.type === "bulk" && e.direction === direction)?.endpointNumber;
      const output = bulk("out");
      if (interfaceClass === PRINTER_CLASS && output !== undefined) {
        return { interfaceNumber, alternateSetting, output, input: bulk("in") };
      }
    }
  }
  throw new Error("이 USB 장치에서 프린터를 찾지 못했습니다.");
}

async function open(device: UsbDevice): Promise<Connection> {
  let target: ReturnType<typeof findInterface>;
  try {
    await device.open();
    if (!device.configuration) await device.selectConfiguration(1);
    target = findInterface(device);
    await device.claimInterface(target.interfaceNumber);
    if (target.alternateSetting !== 0) {
      await device.selectAlternateInterface(target.interfaceNumber, target.alternateSetting);
    }
  } catch (e) {
    await device.close().catch(() => {});
    if (e instanceof DOMException) {
      throw new Error(
        `USB 프린터를 열지 못했습니다. 운영체제의 프린터 드라이버가 쓰고 있으면 브라우저가 열 수 없습니다. Windows에서는 대부분 그렇습니다. (${e.message})`,
      );
    }
    throw e;
  }
  const { output, input } = target;
  const inbox = new Inbox();
  let open = true;
  if (input !== undefined) {
    void (async () => {
      try {
        while (open) {
          const { data, status } = await device.transferIn(input, 512);
          if (status !== "ok") break;
          if (data?.byteLength) {
            inbox.push(new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice());
          } else {
            // 빈 응답을 바로바로 주는 프린터가 있어 쉬지 않으면 화면이 멈춘다
            await new Promise((resolve) => setTimeout(resolve, 50));
          }
        }
      } catch {
        // 닫으면 기다리던 읽기가 오류로 끝난다
      } finally {
        inbox.end();
      }
    })();
  }
  const close = async () => {
    open = false;
    await device.close();
  };
  return {
    write: (data) =>
      inChunks(data, CHUNK, async (chunk) => {
        const { status, bytesWritten } = await device.transferOut(output, chunk);
        if (status !== "ok" || bytesWritten !== chunk.length) {
          throw new Error("프린터가 데이터를 받지 않았습니다");
        }
      }),
    read: (ms) => inbox.read(ms),
    close,
    abort: () => within(close(), 2_000).catch(() => {}),
  };
}

export const usbTransport = (api: UsbApi): WebTransport<UsbDevice> => ({
  info: {
    id: "web-usb",
    name: "USB",
    bidirectional: true,
    fields: [],
    note: "저장하면 브라우저가 기기 선택 창을 띄웁니다. Windows에서는 프린터 드라이버 때문에 대부분 열리지 않습니다. 실제 프린터로 시험하지 않은 연결입니다.",
  },
  request: () =>
    api.requestDevice({ filters: [{ classCode: PRINTER_CLASS }] }).catch((e: unknown) => {
      throw pickError(e);
    }),
  // 일련번호가 없는 같은 기종이 둘이면 구분할 수 없어 다시 고르게 한다
  restore: async (saved) => {
    const same = (await api.getDevices()).filter((d) => {
      const now = describe(d);
      return (
        now.vendorId === saved.vendorId &&
        now.productId === saved.productId &&
        now.serialNumber === saved.serialNumber
      );
    });
    return same.length === 1 ? same[0] : null;
  },
  describe,
  open,
});

const describe = (d: UsbDevice) => ({
  vendorId: d.vendorId,
  productId: d.productId,
  serialNumber: d.serialNumber ?? null,
  name: d.productName ?? null,
});

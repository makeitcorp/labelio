// 브라우저의 프린터: 등록부, 저장, 상태, 인쇄. 데스크톱의 src-tauri/src/commands.rs와 같은 일을 한다
import type {
  ExportedCommands,
  ExportTarget,
  FieldValues,
  PrinterProfile,
  PrinterStatus,
  PrintPage,
  PrintResult,
} from "@/ipc/commands";
import type { MonoOptions } from "@/model/types";
import type { Platform } from "../types";
import { bluetoothTransport } from "./bluetooth";
import type { SavedDevice, WebTransport } from "./connection";
import type { DeviceApis } from "./device-types";
import { downloadTransport } from "./download";
import { MAX_OFFSET_DOTS, NIIMBOT, NIIMBOT_ID } from "./niimbot-info";
import type { NiimbotJob } from "./niimbot";
import { lookupRollSize, type NiimbotRoll, rollStatus } from "./niimbot-roll";
import { serialTransport } from "./serial";
import { usbTransport } from "./usb";
import type { Wasm } from "./wasm";

const KEY = "labelio.web.printers";
const MAX_COPIES = 999;

interface Saved {
  profile: PrinterProfile;
  device: SavedDevice;
}

interface Deps {
  wasm: () => Promise<Wasm>;
  apis: DeviceApis;
  storage: () => Pick<Storage, "getItem" | "setItem">;
  printNiimbot: (job: NiimbotJob) => Promise<void>;
  readNiimbotRoll: (kind: string, device: unknown) => Promise<NiimbotRoll | null>;
  fetch?: typeof fetch;
}

type PrinterApi = Pick<
  Platform,
  | "listDrivers"
  | "listPrinters"
  | "savePrinter"
  | "deletePrinter"
  | "printerStatus"
  | "printLabels"
  | "exportCommands"
>;

const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const offline = (message: string): PrinterStatus => ({
  online: false,
  ready: false,
  paused: null,
  paperOut: null,
  ribbonOut: null,
  headOpen: null,
  labelWidthDots: null,
  labelLengthDots: null,
  message,
});

function toBase64(chunks: Uint8Array[]): string {
  let text = "";
  for (const chunk of chunks) {
    for (let i = 0; i < chunk.length; i += 8192) {
      text += String.fromCharCode(...chunk.subarray(i, i + 8192));
    }
  }
  return btoa(text);
}

/** 파일 이름에 못 쓰는 글자를 뺀다 */
const fileName = (name: string, extension: string) =>
  // eslint-disable-next-line no-control-regex
  `${name.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim() || "label"}.${extension}`;

/** 저장된 값은 손으로 고쳤을 수 있어 범위를 다시 맞춘다 */
function offsetOf({ options }: PrinterProfile): number {
  const dots = Math.trunc(Number(options?.offsetDots)) || 0;
  return Math.max(-MAX_OFFSET_DOTS, Math.min(MAX_OFFSET_DOTS, dots));
}

export function webPrinters({
  wasm,
  apis,
  storage,
  printNiimbot,
  readNiimbotRoll,
  fetch: fetcher,
}: Deps): PrinterApi {
  const devices = [
    apis.bluetooth && bluetoothTransport(apis.bluetooth),
    apis.serial && serialTransport(apis.serial),
    apis.usb && usbTransport(apis.usb),
  ].filter((t) => t !== undefined) as WebTransport[];
  const transports = [...devices, downloadTransport(devices.length > 0) as WebTransport];
  const ids = transports.map((t) => t.info.id);
  const hasNiimbot = NIIMBOT.transports!.some((id) => ids.includes(id));

  /** 이번 방문에서 고른 장치. 새로 고침하면 restore로 되찾는다 */
  const live = new Map<string, unknown>();

  const transportOf = (profile: PrinterProfile) => {
    const found = transports.find((t) => t.info.id === profile.transport.kind);
    if (!found) throw new Error("이 브라우저에서 쓸 수 없는 연결 방식입니다. 프린터를 수정해 주세요.");
    return found;
  };

  const readAll = (): Saved[] => {
    const text = storage().getItem(KEY);
    if (!text) return [];
    const list: unknown = JSON.parse(text);
    if (!Array.isArray(list)) throw new Error("저장된 프린터 목록을 알아볼 수 없습니다.");
    return list as Saved[];
  };
  const writeAll = (list: Saved[]) => storage().setItem(KEY, JSON.stringify(list));
  const get = (id: string): Saved => {
    const found = readAll().find((s) => s.profile.id === id);
    if (!found) throw new Error("등록된 프린터를 찾을 수 없습니다.");
    return found;
  };

  /** 묻지 않고 쓸 수 있는 장치 */
  const known = async ({ profile, device }: Saved): Promise<unknown> => {
    if (live.has(profile.id)) return live.get(profile.id);
    const found = await transportOf(profile).restore(device);
    if (found !== null) live.set(profile.id, found);
    return found;
  };

  const isFile = (t: WebTransport) => t.info.toFile === true;

  const deviceFor = async (saved: Saved): Promise<unknown> => {
    const transport = transportOf(saved.profile);
    if (isFile(transport)) return null;
    const found = await known(saved);
    if (found !== null) return found;
    const picked = await transport.request(saved.profile.language);
    live.set(saved.profile.id, picked);
    const device = transport.describe(picked);
    writeAll(readAll().map((s) => (s.profile.id === saved.profile.id ? { ...s, device } : s)));
    return picked;
  };

  /** 같은 장치를 상태 확인과 인쇄가 동시에 열지 않게 차례로 한다 */
  let last: Promise<unknown> = Promise.resolve();
  const inTurn = <T>(work: () => Promise<T>): Promise<T> => {
    const next = last.then(work, work);
    last = next.catch(() => {});
    return next;
  };

  const settingsOf = ({ language, dpi, media, options }: PrinterProfile) => ({
    language,
    dpi,
    media,
    options,
  });

  const printOnNiimbot = async (
    { profile }: Saved,
    device: unknown,
    pages: PrintPage[],
    options: MonoOptions,
  ) => {
    const { monoBits } = await wasm();
    if (pages.length === 0) throw new Error("인쇄할 라벨이 없습니다.");
    const jobs = pages.map(({ pngDataUrl, copies }, i) => {
      if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
        throw new Error(`${i + 1}번째 장: 장수는 1~${MAX_COPIES} 사이로 입력해 주세요.`);
      }
      return { bits: monoBits(pngDataUrl, options), copies };
    });
    const { dpi, media, transport } = profile;
    const offsetDots = offsetOf(profile);
    await printNiimbot({ kind: transport.kind, device, dpi, media, offsetDots, pages: jobs });
    return { sent: jobs.reduce((n, j) => n + j.copies, 0) };
  };

  return {
    listDrivers: async () => {
      const { listLanguages } = await wasm();
      return {
        languages: [...listLanguages(), ...(hasNiimbot ? [NIIMBOT] : [])],
        transports: transports.map((t) => t.info),
      };
    },

    listPrinters: async () => readAll().map((s) => s.profile),

    savePrinter: async (input) => {
      const { checkLanguage } = await wasm();
      const transport = transportOf(input);
      const { kind } = input.transport;
      const isNiimbot = input.language === NIIMBOT_ID;
      if (isNiimbot && !NIIMBOT.transports!.includes(kind)) {
        throw new Error("님봇은 블루투스나 시리얼 포트로만 연결할 수 있습니다.");
      }
      const settings = isNiimbot ? settingsOf(input) : checkLanguage(settingsOf(input));
      const before = readAll().find((s) => s.profile.id === input.id);
      const profile: PrinterProfile = {
        ...input,
        ...settings,
        id: input.id || crypto.randomUUID(),
      };
      let device: SavedDevice = {};
      if (!isFile(transport)) {
        // 님봇은 허락받는 서비스가 달라 언어를 바꾸면 다시 골라야 한다
        const same =
          before?.profile.transport.kind === kind &&
          (before.profile.language === NIIMBOT_ID) === isNiimbot;
        let picked = same ? await known(before) : null;
        if (picked === null) picked = await transport.request(profile.language);
        live.set(profile.id, picked);
        device = transport.describe(picked);
      }
      const others = readAll();
      const next = { profile, device };
      writeAll(
        others.some((s) => s.profile.id === profile.id)
          ? others.map((s) => (s.profile.id === profile.id ? next : s))
          : [...others, next],
      );
      return profile;
    },

    deletePrinter: async (id) => {
      writeAll(readAll().filter((s) => s.profile.id !== id));
      live.delete(id);
    },

    printerStatus: async (id, ask = false) => {
      // 선택 창은 누른 직후에만 열리므로 다른 일보다 먼저 한다
      if (ask) await deviceFor(get(id)).catch(() => null);
      return inTurn(async () => {
        const saved = get(id);
        const { profile } = saved;
        const transport = transportOf(profile);
        if (profile.language === NIIMBOT_ID) {
          const device = await known(saved);
          if (device === null) {
            return offline("프린터를 다시 골라야 합니다. 이 표시를 누르면 선택 창이 뜹니다.");
          }
          try {
            const roll = await readNiimbotRoll(profile.transport.kind, device);
            const size = roll && (await lookupRollSize(roll.barcode, fetcher));
            return rollStatus(roll, size, profile.dpi);
          } catch (e) {
            return offline(reason(e));
          }
        }
        if (!transport.info.bidirectional) {
          throw new Error("이 프린터는 상태를 조회할 수 없습니다.");
        }
        const { startStatus } = await wasm();
        const device = await known(saved);
        // 상태는 누르지 않아도 물으므로 여기서 선택 창을 띄울 수 없다
        if (device === null) {
          return offline("프린터를 다시 골라야 합니다. 인쇄를 누르면 선택 창이 뜹니다.");
        }
        const session = startStatus(profile.language);
        try {
          const conn = await transport.open(device, profile.transport, { name: "" });
          try {
            let step = session.next();
            for (;;) {
              if (step.write.length > 0) await conn.write(step.write);
              if (step.status) return step.status;
              const started = performance.now();
              const received = await conn.read(step.timeoutMs);
              step = session.next(received, performance.now() - started);
            }
          } finally {
            await conn.abort();
          }
        } catch (e) {
          return offline(`프린터에 연결하지 못했습니다: ${reason(e)}`);
        } finally {
          session.free();
        }
      });
    },

    printLabels: async (printerId, pages, options): Promise<PrintResult> => {
      const saved = get(printerId);
      const { profile } = saved;
      const transport = transportOf(profile);
      // 선택 창은 누른 직후에만 열리므로 다른 일보다 먼저 한다
      const device = await deviceFor(saved);
      return inTurn(async () => {
        if (profile.language === NIIMBOT_ID) return printOnNiimbot(saved, device, pages, options);
        const { encode } = await wasm();
        const { chunks, extension, sent } = encode(settingsOf(profile), pages, options);
        const conn = await transport
          .open(device, profile.transport as FieldValues, { name: fileName(profile.name, extension) })
          .catch((e: unknown) => {
            throw new Error(`프린터에 연결하지 못했습니다: ${reason(e)}`);
          });
        let page = 0;
        try {
          for (const chunk of chunks) {
            page++;
            await conn.write(chunk);
          }
          await conn.close();
        } catch (e) {
          await conn.abort();
          throw new Error(
            `${chunks.length}장 중 ${page}번째 장을 보내다 실패했습니다: ${reason(e)}. 앞의 장은 이미 인쇄됐을 수 있으니 프린터를 확인해 주세요.`,
          );
        }
        return { sent };
      });
    },

    exportCommands: async (
      target: ExportTarget,
      pages: PrintPage[],
      options: MonoOptions,
    ): Promise<ExportedCommands> => {
      const { encode } = await wasm();
      const settings = "printerId" in target ? settingsOf(get(target.printerId).profile) : target;
      if (settings.language === NIIMBOT_ID) {
        throw new Error("님봇의 명령은 파일로 저장할 수 없습니다.");
      }
      const { chunks, extension } = encode(settings, pages, options);
      return { base64: toBase64(chunks), extension };
    },
  };
}

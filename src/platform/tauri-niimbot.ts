// 데스크톱의 님봇. 프린터와의 대화는 웹과 같은 코드(web/niimbot.ts)가 하고, 블루투스만 Rust를 거친다
import { invoke } from "@tauri-apps/api/core";
import type {
  DriverList,
  LanguageInfo,
  PrinterProfile,
  PrinterStatus,
  PrintPage,
  PrintResult,
  TransportInfo,
} from "@/ipc/commands";
import type { MonoOptions } from "@/model/types";
import { bleDevice } from "./tauri-ble";
import type { NiimbotJob } from "./web/niimbot";
import { NIIMBOT, NIIMBOT_ID, offsetOf } from "./web/niimbot-info";
import { lookupRollSize, rollStatus } from "./web/niimbot-roll";

export { NIIMBOT_ID };
/** src-tauri/src/commands.rs의 BLE와 같다 */
const BLE = "ble";
const MAX_COPIES = 999;

const BLE_TRANSPORT: TransportInfo = {
  id: BLE,
  name: "블루투스",
  bidirectional: true,
  fields: [
    {
      key: "device",
      label: "프린터",
      kind: "device",
      required: true,
      default: null,
      placeholder: null,
      min: null,
      max: null,
      choices: [],
    },
  ],
  note: "프린터를 켜 두면 앱이 알아서 붙습니다. 5분 동안 쓰지 않으면 끊어서 휴대폰 앱이 붙을 수 있게 합니다.",
};

const DESKTOP_NIIMBOT: LanguageInfo = { ...NIIMBOT, transports: [BLE] };

/** Rust의 목록에 님봇과 블루투스를 더한다. 다른 언어는 블루투스로 보낼 수 없다 */
export function withNiimbot(drivers: DriverList): DriverList {
  const others = drivers.transports.map((t) => t.id);
  return {
    languages: [
      ...drivers.languages.map((l) => ({ ...l, transports: l.transports ?? others })),
      DESKTOP_NIIMBOT,
    ],
    transports: [...drivers.transports, BLE_TRANSPORT],
  };
}

const niimbot = () => import("./web/niimbot");
const reason = (e: unknown) => (e instanceof Error ? e.message : String(e));
const deviceOf = (profile: PrinterProfile) => bleDevice(String(profile.transport.device));

/** 상태 확인과 인쇄가 같은 프린터에 동시에 말을 걸지 않게 차례로 한다 */
let last: Promise<unknown> = Promise.resolve();
function inTurn<T>(work: () => Promise<T>): Promise<T> {
  const next = last.then(work, work);
  last = next.catch(() => {});
  return next;
}

export const niimbotStatus = (profile: PrinterProfile): Promise<PrinterStatus> =>
  inTurn(async () => {
    try {
      const { readNiimbotRoll } = await niimbot();
      const roll = await readNiimbotRoll(BLE, deviceOf(profile));
      const size = roll && (await lookupRollSize(roll.barcode));
      return rollStatus(roll, size, profile.dpi);
    } catch (e) {
      return {
        online: false,
        ready: false,
        paused: null,
        paperOut: null,
        ribbonOut: null,
        headOpen: null,
        labelWidthDots: null,
        labelLengthDots: null,
        message: reason(e),
      };
    }
  });

interface RawBits {
  width: number;
  height: number;
  data: number[];
}

export async function niimbotPrint(
  profile: PrinterProfile,
  pages: PrintPage[],
  options: MonoOptions,
): Promise<PrintResult> {
  if (pages.length === 0) throw new Error("인쇄할 라벨이 없습니다.");
  const jobs: NiimbotJob["pages"] = [];
  for (const [i, { pngDataUrl, copies }] of pages.entries()) {
    if (!Number.isInteger(copies) || copies < 1 || copies > MAX_COPIES) {
      throw new Error(`${i + 1}번째 장: 장수는 1~${MAX_COPIES} 사이로 입력해 주세요.`);
    }
    const raw = await invoke<RawBits>("mono_bits", { pngDataUrl, options });
    jobs.push({ bits: { ...raw, data: Uint8Array.from(raw.data) }, copies });
  }
  return inTurn(async () => {
    const { printNiimbot } = await niimbot();
    await printNiimbot({
      kind: BLE,
      device: deviceOf(profile),
      dpi: profile.dpi,
      media: profile.media,
      offsetDots: offsetOf(profile),
      pages: jobs,
    });
    return { sent: jobs.reduce((n, j) => n + j.copies, 0) };
  });
}

/** 프린터를 지우거나 다른 기기로 바꿀 때 */
export async function niimbotForget(): Promise<void> {
  const { disconnectNiimbot } = await niimbot();
  await disconnectNiimbot();
}

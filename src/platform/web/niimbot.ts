// 님봇 어댑터. 대화형 프로토콜이라 연결까지 niimbluelib이 맡는다. 라이브러리 타입은 이 파일 밖으로 나가지 않는다
import type { EncodedImage, NiimbotAbstractClient } from "@mmote/niimbluelib";
import type { MediaKind, MediaOptions } from "@/ipc/commands";
import { mmToDots } from "@/model/units";
import { type NiimbotRoll, parseRoll } from "./niimbot-roll";

export interface MonoBits {
  width: number;
  height: number;
  /** 한 줄을 바이트로 올림. 왼쪽이 높은 비트, 1이 검정 */
  data: Uint8Array;
}

export interface NiimbotJob {
  kind: string;
  device: unknown;
  dpi: number;
  media?: MediaOptions | null;
  /** 인쇄 폭 방향으로 밀 도트 수. +는 오른쪽 */
  offsetDots?: number;
  pages: { bits: MonoBits; copies: number }[];
}

type Library = typeof import("@mmote/niimbluelib");

/** 이 시간 동안 진행이 없으면 멈춘 것으로 본다. 라이브러리는 끝없이 묻는다 */
const STALL_MS = 30_000;

async function load(): Promise<Library> {
  const module = (await import("@mmote/niimbluelib")) as Library & { default?: Library };
  // CommonJS라 번들러에 따라 default 안에 들어온다
  return module.ImageEncoder ? module : module.default!;
}

/** 인쇄 폭을 넘는 라벨에서 한쪽에 이만큼까지는 잘라도 된다 */
const MAX_TRIM_MM = 1.5;

/** 인쇄 폭에 걸리는 방향(sideways면 세로)의 가운데 size도트만 남긴다 */
export function trimBits(bits: MonoBits, size: number, sideways: boolean): MonoBits {
  const stride = Math.ceil(bits.width / 8);
  if (sideways) {
    const skip = Math.floor((bits.height - size) / 2);
    return { width: bits.width, height: size, data: bits.data.slice(skip * stride, (skip + size) * stride) };
  }
  const skip = Math.floor((bits.width - size) / 2);
  const out = new Uint8Array(Math.ceil(size / 8) * bits.height);
  for (let y = 0; y < bits.height; y++) {
    for (let x = 0; x < size; x++) {
      const from = x + skip;
      if (bits.data[y * stride + (from >> 3)] & (0x80 >> (from & 7))) {
        out[y * Math.ceil(size / 8) + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  return { width: size, height: bits.height, data: out };
}

/**
 * 인쇄 폭 방향(sideways면 세로)으로 내용을 민다. 크기는 그대로이고 밀려난 곳은 흰색이다.
 * +는 나온 라벨의 오른쪽. sideways는 encodeBits가 시계 방향으로 돌리므로 그림에서는 위쪽이 오른쪽이 된다
 */
export function shiftBits(bits: MonoBits, dots: number, sideways: boolean): MonoBits {
  if (dots === 0) return bits;
  const { width, height, data } = bits;
  const stride = Math.ceil(width / 8);
  const out = new Uint8Array(stride * height);
  const [dx, dy] = sideways ? [0, -dots] : [dots, 0];
  for (let y = Math.max(0, dy); y < Math.min(height, height + dy); y++) {
    for (let x = Math.max(0, dx); x < Math.min(width, width + dx); x++) {
      const from = x - dx;
      if (data[(y - dy) * stride + (from >> 3)] & (0x80 >> (from & 7))) {
        out[y * stride + (x >> 3)] |= 0x80 >> (x & 7);
      }
    }
  }
  return { width, height, data: out };
}

/** direction이 left인 기종은 라벨을 시계 방향으로 90도 돌려 넣는다 */
export function encodeBits(lib: Library, bits: MonoBits, direction: "left" | "top"): EncodedImage {
  const { width, height, data } = bits;
  const stride = Math.ceil(width / 8);
  const color = (x: number, y: number) =>
    x >= 0 && x < width && y >= 0 && y < height && data[y * stride + (x >> 3)] & (0x80 >> (x & 7))
      ? 0x000000
      : 0xffffff;
  return lib.ImageEncoder.encode(
    {
      width,
      height,
      getPixelColor: (col: number, row: number) =>
        direction === "left" ? color(row, height - 1 - col) : color(col, row),
    } as Parameters<Library["ImageEncoder"]["encode"]>[0],
    lib.PageColorType.SingleColor,
    direction,
  );
}

const PRINT_ERRORS: Record<string, string> = {
  CoverOpen: "뚜껑이 열려 있습니다",
  LackPaper: "용지가 없습니다",
  PaperOutException: "용지가 걸렸거나 제대로 나오지 않았습니다",
  LowBattery: "배터리가 부족합니다",
  Overheat: "프린터가 너무 뜨겁습니다. 식은 뒤 다시 해 주세요",
  PrinterBusy: "프린터가 다른 작업을 하고 있습니다",
  UserCancel: "프린터에서 취소했습니다",
  WrongPaper: "이 프린터에 맞지 않는 용지입니다",
  NoRibbon: "리본이 없습니다",
};

function explain(lib: Library, e: unknown): string {
  if (e instanceof lib.PrintError) {
    const known = PRINT_ERRORS[lib.PrinterErrorCode[e.reasonId]];
    if (known) return known;
  }
  return e instanceof Error ? e.message : String(e);
}

const MEDIA_NAMES: Record<MediaKind, string> = {
  gap: "간격 있는 라벨",
  mark: "검은 표시 있는 용지",
  continuous: "이어진 용지",
};

/** 라이브러리가 고른 인쇄 방식으로는 응답이 끊기는 기종. 실물로 확인한 것만 적는다 */
const TASK_OVERRIDES: Record<string, string> = { B21S_C2B: "B1" };

/** 이만큼 안 쓰면 끊어서 다른 기기가 붙을 수 있게 한다 */
const IDLE_MS = 5 * 60_000;

interface Session {
  client: NiimbotAbstractClient;
  timer?: ReturnType<typeof setTimeout>;
}
/** 붙여 둔 프린터. 붙였다 끊기를 되풀이하면 프린터가 소리를 내고 브라우저가 다시 못 붙는다 */
const sessions = new Map<unknown, Session>();

async function drop(device: unknown): Promise<void> {
  const session = sessions.get(device);
  if (!session) return;
  sessions.delete(device);
  clearTimeout(session.timer);
  await session.client.disconnect().catch(() => {});
}

/** 붙어 있으면 그대로 쓰고, 아니면 붙인다 */
async function connect(lib: Library, kind: string, device: unknown): Promise<NiimbotAbstractClient> {
  const kept = sessions.get(device);
  if (kept?.client.isConnected()) {
    clearTimeout(kept.timer);
    kept.timer = setTimeout(() => void drop(device), IDLE_MS);
    return kept.client;
  }
  await drop(device);
  const serial = kind === "web-serial";
  const client: NiimbotAbstractClient = serial
    ? new lib.NiimbotSerialClient()
    : new lib.NiimbotBluetoothClient();
  // 인쇄 중에 다른 질문이 끼어들지 않게 한다
  client.setHeartbeatAutoStart(false);
  const open = () =>
    (client as { connect(options: object): Promise<unknown> }).connect(
      serial ? { authorizedPort: device } : { authorizedDevice: device },
    );
  try {
    try {
      await open();
    } catch (e) {
      if (serial) throw e;
      // 한 번 끊은 블루투스 기기는 브라우저가 다시 봐야 붙는다
      await seen(device);
      await open();
    }
  } catch (e) {
    await client.disconnect().catch(() => {});
    throw new Error(`프린터에 연결하지 못했습니다: ${explain(lib, e)}`);
  }
  sessions.set(device, { client, timer: setTimeout(() => void drop(device), IDLE_MS) });
  return client;
}

/** 붙여 둔 프린터를 모두 끊는다 */
export async function disconnectNiimbot(): Promise<void> {
  await Promise.all([...sessions.keys()].map(drop));
}

/** 기기의 광고를 한 번 받을 때까지 기다린다. 지원하지 않는 브라우저는 잠깐만 쉰다 */
async function seen(device: unknown, timeoutMs = 6000): Promise<void> {
  const target = device as EventTarget & {
    watchAdvertisements?: (options: { signal: AbortSignal }) => Promise<void>;
  };
  if (typeof target.watchAdvertisements !== "function") {
    await new Promise((done) => setTimeout(done, 1000));
    return;
  }
  const stop = new AbortController();
  try {
    await new Promise<void>((done) => {
      const timer = setTimeout(done, timeoutMs);
      target.addEventListener(
        "advertisementreceived",
        () => {
          clearTimeout(timer);
          done();
        },
        { once: true, signal: stop.signal },
      );
      target.watchAdvertisements!({ signal: stop.signal }).catch(() => {
        clearTimeout(timer);
        done();
      });
    });
  } finally {
    stop.abort();
  }
}

/** 끼워진 라벨 롤. 태그가 없거나 읽지 못하면 null */
export async function readNiimbotRoll(kind: string, device: unknown): Promise<NiimbotRoll | null> {
  const lib = await load();
  const client = await connect(lib, kind, device);
  try {
    // 라이브러리의 해석은 새 펌웨어의 덧붙은 칸에서 실패하므로 원본을 직접 읽는다
    const packet = await client.sendPacketWaitResponse(lib.PacketGenerator.rfidInfo(), 3000);
    return parseRoll(Uint8Array.from(packet.data));
  } catch {
    await drop(device);
    return null;
  } finally {
    // 시리얼 포트는 쥐고 있으면 다른 프로그램이 못 쓴다
    if (kind === "web-serial") await drop(device);
  }
}

export async function printNiimbot(job: NiimbotJob, stallMs = STALL_MS): Promise<void> {
  const lib = await load();
  const client = await connect(lib, job.kind, job.device);
  try {
    const meta = client.getModelMetadata();
    const taskName = (meta && TASK_OVERRIDES[meta.model]) || client.getPrintTaskType();
    if (!meta || !taskName) {
      throw new Error("아직 지원하지 않는 님봇 기종입니다.");
    }
    const model = meta.model;
    if (meta.dpi !== job.dpi) {
      throw new Error(`${model}의 해상도는 ${meta.dpi}dpi입니다. 프린터와 라벨의 해상도를 맞춰 주세요.`);
    }
    const density = job.media?.density ?? meta.densityDefault;
    if (density < meta.densityMin || density > meta.densityMax) {
      throw new Error(`${model}의 농도는 ${meta.densityMin}~${meta.densityMax}입니다.`);
    }
    const { WithGaps, Black, Continuous } = lib.LabelType;
    let labelType: number;
    if (job.media?.kind) {
      labelType = { gap: WithGaps, mark: Black, continuous: Continuous }[job.media.kind];
      if (!meta.paperTypes.includes(labelType)) {
        throw new Error(`${model}은 ${MEDIA_NAMES[job.media.kind]}를 지원하지 않습니다.`);
      }
    } else {
      // 정하지 않았으면 라벨 롤의 태그가 알려 준 종류를 쓴다
      const tagged = client.getRfidInfo().labelRfidInfo?.consumablesType;
      labelType = tagged !== undefined && meta.paperTypes.includes(tagged) ? tagged : meta.paperTypes[0];
    }

    // 50mm 라벨처럼 인쇄 폭보다 조금 넓은 용지는 양쪽을 고르게 잘라 찍는다. 그보다 넓으면 크기가 틀린 것이다
    const { printheadWidth } = client.getPrinterInfo();
    const sideways = meta.printDirection === "left";
    const images = job.pages.map(({ bits, copies }) => {
      const across = sideways ? bits.height : bits.width;
      if (printheadWidth && across > printheadWidth) {
        if (across - printheadWidth > 2 * mmToDots(MAX_TRIM_MM, job.dpi)) {
          throw new Error(
            `라벨이 ${model}의 인쇄 폭(${printheadWidth}도트)보다 넓습니다(${across}도트). 라벨 크기나 인쇄 방향을 바꿔 주세요.`,
          );
        }
      }
      // 먼저 밀고 자른다. 넓은 라벨은 어차피 버릴 가장자리부터 밀려 나간다
      bits = shiftBits(bits, job.offsetDots ?? 0, sideways);
      if (printheadWidth && across > printheadWidth) bits = trimBits(bits, printheadWidth, sideways);
      return { image: encodeBits(lib, bits, meta.printDirection), copies };
    });

    const totalPages = images.reduce((n, { copies }) => n + copies, 0);
    const task = client.protocol.newPrintTask(taskName as Parameters<typeof client.protocol.newPrintTask>[0], { totalPages, density, labelType });
    let page = 0;
    try {
      await untilStalled(client, stallMs, async () => {
        await task.printInit();
        for (const { image, copies } of images) {
          page++;
          await task.printPage(image, copies);
          await task.waitForPageFinished();
        }
        await task.waitForFinished();
      });
    } catch (e) {
      throw new Error(
        page === 0
          ? `인쇄를 시작하지 못했습니다: ${explain(lib, e)}.`
          : `${images.length}장 중 ${page}번째 장을 인쇄하다 실패했습니다: ${explain(lib, e)}. 앞의 장은 이미 인쇄됐을 수 있으니 프린터를 확인해 주세요.`,
      );
    } finally {
      await client.protocol.printEnd().catch(() => {});
    }
  } catch (e) {
    // 어디서 멈췄는지 모르니 다음에는 새로 붙는다
    await drop(job.device);
    throw e;
  } finally {
    if (job.kind === "web-serial") await drop(job.device);
  }
}

async function untilStalled(client: NiimbotAbstractClient, ms: number, work: () => Promise<void>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let last = "";
  let giveUp!: (e: Error) => void;
  const stalled = new Promise<never>((_, reject) => (giveUp = reject));
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(() => giveUp(new Error("프린터가 응답하지 않습니다")), ms);
  };
  const onProgress = (e: object) => {
    const now = JSON.stringify(e);
    if (now === last) return;
    last = now;
    restart();
  };
  client.on("printprogress", onProgress);
  client.on("printpacketprogress", onProgress);
  restart();
  try {
    await Promise.race([work(), stalled]);
  } finally {
    clearTimeout(timer);
    client.off("printprogress", onProgress);
    client.off("printpacketprogress", onProgress);
  }
}

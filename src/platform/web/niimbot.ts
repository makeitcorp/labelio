// 님봇 어댑터. 대화형 프로토콜이라 연결까지 niimbluelib이 맡는다. 라이브러리 타입은 이 파일 밖으로 나가지 않는다
import type { EncodedImage, NiimbotAbstractClient } from "@mmote/niimbluelib";
import type { MediaKind, MediaOptions } from "@/ipc/commands";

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

export async function printNiimbot(job: NiimbotJob, stallMs = STALL_MS): Promise<void> {
  const lib = await load();
  const serial = job.kind === "web-serial";
  const client: NiimbotAbstractClient = serial
    ? new lib.NiimbotSerialClient()
    : new lib.NiimbotBluetoothClient();
  // 짧게 붙었다 끊는다. 인쇄 중에 다른 질문이 끼어들지 않게 한다
  client.setHeartbeatAutoStart(false);
  try {
    try {
      await (client as { connect(options: object): Promise<unknown> }).connect(
        serial ? { authorizedPort: job.device } : { authorizedDevice: job.device },
      );
    } catch (e) {
      throw new Error(`프린터에 연결하지 못했습니다: ${explain(lib, e)}`);
    }
    const meta = client.getModelMetadata();
    const taskName = client.getPrintTaskType();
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

    const images = job.pages.map(({ bits, copies }) => ({
      image: encodeBits(lib, bits, meta.printDirection),
      copies,
    }));
    const { printheadWidth } = client.getPrinterInfo();
    for (const { image } of images) {
      if (printheadWidth && image.cols > printheadWidth) {
        throw new Error(
          `라벨이 ${model}의 인쇄 폭(${printheadWidth}도트)보다 넓습니다(${image.cols}도트). 라벨 크기나 인쇄 방향을 바꿔 주세요.`,
        );
      }
    }

    const totalPages = images.reduce((n, { copies }) => n + copies, 0);
    const task = client.protocol.newPrintTask(taskName, { totalPages, density, labelType });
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
  } finally {
    await client.disconnect().catch(() => {});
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

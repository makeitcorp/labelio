import type { FieldValues, TransportInfo } from "@/ipc/commands";

export interface Connection {
  write(data: Uint8Array): Promise<void>;
  /** null이면 시간 초과, 빈 배열이면 상대가 닫음 */
  read(timeoutMs: number): Promise<Uint8Array | null>;
  /** 보낸 것이 끝까지 나가게 하고 닫는다 */
  close(): Promise<void>;
  /** 실패한 뒤 남은 것을 버리고 닫는다. 던지지 않는다 */
  abort(): Promise<void>;
}

/** 다음에 왔을 때 같은 장치를 알아볼 만큼만 */
export type SavedDevice = Record<string, string | number | null>;

export interface WebTransport<D = unknown> {
  info: TransportInfo;
  /** 브라우저의 선택창을 띄운다. 사용자가 누른 직후에만 열린다 */
  request(language: string): Promise<D>;
  /** 전에 허락받은 장치. 되찾을 수 없으면 null */
  restore(saved: SavedDevice): Promise<D | null>;
  describe(device: D): SavedDevice;
  open(device: D, values: FieldValues, file: { name: string }): Promise<Connection>;
}

const WRITE_TIMEOUT_MS = 30_000;

/** 용지가 떨어지거나 멈춘 프린터는 받기를 멈춘다. 화면이 끝없이 기다리지 않게 한다 */
export async function within<T>(work: Promise<T>, ms = WRITE_TIMEOUT_MS): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("프린터가 데이터를 더 받지 않습니다")), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** 조각으로 나눠 순서대로 보낸다 */
export async function inChunks(
  data: Uint8Array,
  size: number,
  send: (chunk: Uint8Array<ArrayBuffer>) => Promise<unknown>,
) {
  for (let at = 0; at < data.length; at += size) {
    await within(send(Uint8Array.from(data.subarray(at, at + size))));
  }
}

/** 아무 때나 들어오는 응답을 모아 두었다가 read에 내준다 */
export class Inbox {
  private chunks: Uint8Array[] = [];
  private ended = false;
  private wake: (() => void) | null = null;

  push(data: Uint8Array) {
    if (data.length === 0) return;
    this.chunks.push(data);
    this.wake?.();
  }

  end() {
    this.ended = true;
    this.wake?.();
  }

  async read(timeoutMs: number): Promise<Uint8Array | null> {
    if (this.chunks.length === 0 && !this.ended) {
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, timeoutMs);
        this.wake = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      this.wake = null;
    }
    return this.chunks.shift() ?? (this.ended ? new Uint8Array() : null);
  }
}

const isNamed = (e: unknown, name: string) => e instanceof Error && e.name === name;

/** 선택창에서 난 오류를 사용자가 읽을 문장으로 */
export function pickError(e: unknown): Error {
  if (isNamed(e, "NotFoundError")) return new Error("기기를 고르지 않았습니다.");
  if (isNamed(e, "SecurityError") || isNamed(e, "NotAllowedError")) {
    return new Error(
      "브라우저가 기기 선택 창을 열지 못했습니다. 「프린터 관리」에서 이 프린터를 수정하고 저장하면 다시 고를 수 있습니다.",
    );
  }
  return new Error(`기기를 고르지 못했습니다: ${e instanceof Error ? e.message : String(e)}`);
}

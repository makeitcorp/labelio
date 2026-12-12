import QRCode from "qrcode";
import type { QrElement } from "../model/types";

export interface QrMatrix {
  size: number;
  isDark: (row: number, col: number) => boolean;
}

/** 내용이 비었거나 너무 길어 그릴 수 없을 때 자리만 잡아 줄 칸 수 */
const FALLBACK_SIZE = 25;
const CACHE_LIMIT = 200;
const cache = new Map<string, QrMatrix | null>();

/** 내용이 비었거나 QR 용량을 넘으면 null */
export function qrMatrix(el: Pick<QrElement, "content" | "ecc">): QrMatrix | null {
  const key = `${el.ecc}:${el.content}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  let result: QrMatrix | null = null;
  if (el.content) {
    try {
      const { modules } = QRCode.create(el.content, { errorCorrectionLevel: el.ecc });
      result = {
        size: modules.size,
        isDark: (row, col) => Boolean(modules.data[row * modules.size + col]),
      };
    } catch {
      result = null;
    }
  }
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}

export function qrModuleCount(el: Pick<QrElement, "content" | "ecc">): number {
  return qrMatrix(el)?.size ?? FALLBACK_SIZE;
}

export interface Span {
  start: number;
  length: number;
}

/** 이어진 검은 칸끼리 묶는다 */
export function darkSpans(size: number, isDark: (i: number) => boolean): Span[] {
  const spans: Span[] = [];
  let start = -1;
  for (let i = 0; i <= size; i++) {
    const dark = i < size && isDark(i);
    if (dark && start < 0) start = i;
    if (!dark && start >= 0) {
      spans.push({ start, length: i - start });
      start = -1;
    }
  }
  return spans;
}

export interface DarkRun {
  row: number;
  col: number;
  length: number;
}

/** 이어진 검은 칸을 한 사각형으로 묶는다 (확대했을 때 칸 사이 틈이 덜 보인다) */
export function darkRuns(matrix: QrMatrix): DarkRun[] {
  return Array.from({ length: matrix.size }, (_, row) =>
    darkSpans(matrix.size, (col) => matrix.isDark(row, col)).map(({ start, length }) => ({
      row,
      col: start,
      length,
    })),
  ).flat();
}

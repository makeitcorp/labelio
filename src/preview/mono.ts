import { renderDocToPng } from "@/editor";
import type { MonoPreview } from "@/ipc/commands";
import type { LabelDoc } from "@/model/types";
import { platform } from "@/platform";

/** 문서를 인쇄와 같은 경로(캔버스 -> Rust 1비트 변환)로 그린다 */
export async function renderMono(doc: LabelDoc): Promise<MonoPreview> {
  return platform.previewMono(await renderDocToPng(doc), doc.mono);
}

export function dataUrlToBytes(dataUrl: string): Uint8Array {
  const marker = ";base64,";
  const at = dataUrl.indexOf(marker);
  if (at < 0) throw new Error("그림 데이터 형식이 잘못되었습니다");
  return base64ToBytes(dataUrl.slice(at + marker.length));
}

export const base64ToBytes = (base64: string): Uint8Array =>
  Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));

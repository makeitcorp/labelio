import type { LabelElement, LabelSize } from "../model/types";
import { elementBounds, type Box } from "./geometry";

/** 붙을 수 있는 자리 (라벨 좌표) */
export interface SnapLines {
  x: number[];
  y: number[];
}

export function snapLines(label: LabelSize, elements: LabelElement[], excludeIds: string[]): SnapLines {
  const lines: SnapLines = {
    x: [0, label.widthDots / 2, label.widthDots],
    y: [0, label.heightDots / 2, label.heightDots],
  };
  for (const el of elements) {
    if (el.hidden || excludeIds.includes(el.id)) continue;
    const b = elementBounds(el);
    lines.x.push(b.x, b.x + b.width / 2, b.x + b.width);
    lines.y.push(b.y, b.y + b.height / 2, b.y + b.height);
  }
  return lines;
}

const anchors = (start: number, size: number) => [start, start + size / 2, start + size];

/** positions 중 하나가 가장 가까운 선에 닿으려면 옮겨야 하는 정수 거리. 없으면 0 */
export function snapOffset(positions: number[], lines: number[], tolerance: number): number {
  let best: number | null = null;
  for (const p of positions) {
    for (const line of lines) {
      const d = line - p;
      if (Math.abs(d) <= tolerance && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
  }
  return best === null ? 0 : Math.round(best) + 0;
}

export function snapMove(box: Box, lines: SnapLines, tolerance: number) {
  return {
    dx: snapOffset(anchors(box.x, box.width), lines.x, tolerance),
    dy: snapOffset(anchors(box.y, box.height), lines.y, tolerance),
  };
}

/** 지금 상자와 맞닿은 선만 고른다. 가운데는 정수로 맞추느라 반 도트 어긋날 수 있다 */
export function activeGuides(box: Box, lines: SnapLines): SnapLines {
  const pick = (positions: number[], candidates: number[]) => [
    ...new Set(candidates.filter((c) => positions.some((p) => Math.abs(p - c) <= 0.5))),
  ];
  return {
    x: pick(anchors(box.x, box.width), lines.x),
    y: pick(anchors(box.y, box.height), lines.y),
  };
}

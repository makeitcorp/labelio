import type { LabelSize } from "../model/types";
import type { Box, Point, Size } from "./geometry";

/** 화면 px = 도트 * scale + (x, y) */
export interface View {
  scale: number;
  x: number;
  y: number;
}

const MIN_SCALE = 0.1;
const MAX_SCALE = 16;
const FIT_PADDING = 48;

/** 라벨이 영역보다 클 때 가장자리가 안쪽으로 들어올 수 있는 최대 비율 */
const OVERSCROLL = 0.12;
/** 라벨이 영역보다 작을 때 영역 가장자리와 두는 틈 (px) */
const EDGE_GAP = 8;

const clampScale = (s: number) => Math.max(MIN_SCALE, Math.min(MAX_SCALE, s));

export function fitView(area: Size, label: LabelSize): View {
  const scale = clampScale(
    Math.min(
      (area.width - FIT_PADDING * 2) / label.widthDots,
      (area.height - FIT_PADDING * 2) / label.heightDots,
    ),
  );
  return {
    scale,
    x: Math.round((area.width - label.widthDots * scale) / 2),
    y: Math.round((area.height - label.heightDots * scale) / 2),
  };
}

/** at(화면 px)에 있던 자리가 그대로 있도록 확대·축소한다 */
export function zoomAt(view: View, at: Point, factor: number): View {
  const scale = clampScale(view.scale * factor);
  const k = scale / view.scale;
  return { scale, x: at.x - (at.x - view.x) * k, y: at.y - (at.y - view.y) * k };
}

/** 두 손가락이 from에서 to로 움직였을 때의 화면. 손가락 사이에 있던 자리가 계속 그 사이에 있다 */
export function pinchView(view: View, from: [Point, Point], to: [Point, Point]): View {
  const middle = ([a, b]: [Point, Point]) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  const spread = ([a, b]: [Point, Point]) => Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
  const start = middle(from);
  const end = middle(to);
  const zoomed = zoomAt(view, start, spread(to) / spread(from));
  return { ...zoomed, x: zoomed.x + end.x - start.x, y: zoomed.y + end.y - start.y };
}

function clampAxis(pos: number, size: number, area: number): number {
  const free = area - size;
  if (free >= 0) {
    const gap = Math.min(EDGE_GAP, free / 2);
    return Math.max(gap, Math.min(free - gap, pos));
  }
  // 여백을 넘친 만큼만 허용해서, 축소하다 영역보다 작아지는 순간에 튀지 않게 한다
  const margin = Math.min(area * OVERSCROLL, -free);
  return Math.max(free - margin, Math.min(margin, pos));
}

/** 라벨이 화면 밖으로 사라지지 않게 위치를 제한한다. 배율은 그대로 둔다 */
export function clampView(view: View, area: Size, label: LabelSize): View {
  const x = clampAxis(view.x, label.widthDots * view.scale, area.width);
  const y = clampAxis(view.y, label.heightDots * view.scale, area.height);
  return x === view.x && y === view.y ? view : { ...view, x, y };
}

export const toLabel = (view: View, p: Point): Point => ({
  x: (p.x - view.x) / view.scale,
  y: (p.y - view.y) / view.scale,
});

export const toScreen = (view: View, p: Point): Point => ({
  x: p.x * view.scale + view.x,
  y: p.y * view.scale + view.y,
});

export const boxToScreen = (view: View, b: Box): Box => ({
  ...toScreen(view, b),
  width: b.width * view.scale,
  height: b.height * view.scale,
});

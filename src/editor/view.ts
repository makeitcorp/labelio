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

// 손가락은 마우스보다 굵고 떨린다. 보이는 크기는 그대로 두고 잡히는 자리만 넓히는 계산
import type { LabelElement } from "../model/types";
import { elementBounds, type Point } from "./geometry";
import { handlePoint, handlesFor, type Handle } from "./resize";
import { boxToScreen, toScreen, type View } from "./view";

/** 손가락으로 잡는 자리의 한 변 (px) */
export const TOUCH_SIZE = 44;
/** 요소가 클 때 손잡이 자리가 안쪽으로 들어오는 최대 거리 (px) */
const MAX_INSET = 17;

/** 가운데에 옮길 자리를 TOUCH_SIZE만큼 남기고, 모자란 만큼은 바깥에서 채운다 */
const insetOf = (length: number) => Math.max(0, Math.min(MAX_INSET, (length - TOUCH_SIZE) / 2));

/** edge에서 바깥쪽으로 잰 거리가 손잡이 자리 안인지 */
const inBand = (outward: number, length: number) => {
  const inset = insetOf(length);
  return outward >= -inset && outward <= TOUCH_SIZE - inset;
};

/** 손가락 자리(화면 px)에 걸리는 손잡이. 겹치면 가장 가까운 것 */
export function touchHandle(
  el: LabelElement,
  view: View,
  at: Point,
  outset: number,
): Handle | undefined {
  const handles = handlesFor(el);
  const spot = (h: Handle) => toScreen(view, handlePoint(el, h, outset / view.scale));
  const distance = (h: Handle) => {
    const p = spot(h);
    return Math.hypot(p.x - at.x, p.y - at.y);
  };

  let reaches: (h: Handle) => boolean;
  if (el.type === "line") {
    const [a, b] = handles.map(spot);
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const ux = length ? (b.x - a.x) / length : 1;
    const uy = length ? (b.y - a.y) / length : 0;
    reaches = (h) => {
      const end = h.sx < 0 ? a : b;
      const dx = at.x - end.x;
      const dy = at.y - end.y;
      const aside = Math.abs(dx * uy - dy * ux);
      return inBand((dx * ux + dy * uy) * h.sx, length) && aside <= TOUCH_SIZE / 2;
    };
  } else {
    const box = boxToScreen(view, elementBounds(el));
    const axis = (side: number, pos: number, start: number, length: number) =>
      side === 0
        ? Math.abs(pos - start - length / 2) <= TOUCH_SIZE / 2
        : inBand(side < 0 ? start - pos : pos - start - length, length);
    reaches = (h) =>
      axis(h.sx, at.x, box.x, box.width) && axis(h.sy, at.y, box.y, box.height);
  }

  return handles
    .filter(reaches)
    .reduce<Handle | undefined>(
      (best, h) => (best && distance(best) <= distance(h) ? best : h),
      undefined,
    );
}

export interface Span {
  top: number;
  bottom: number;
}

const LIFT_MARGIN = 12;

/** 입력칸이 보이는 자리(키보드 위)에 들어오도록 화면을 올릴 거리 (px, 내리면 음수) */
export function liftToShow(box: Span, visible: Span): number {
  // 다 안 들어가면 이어서 쓰는 끝 쪽을 보여 준다
  const up = box.bottom + LIFT_MARGIN - visible.bottom;
  if (up > 0) return Math.ceil(up);
  const down = Math.min(visible.top + LIFT_MARGIN - box.top, -up);
  return down > 0 ? -Math.floor(down) : 0;
}

const DOUBLE_TAP_MS = 350;
const DOUBLE_TAP_PX = 30;

export interface Tap {
  at: Point;
  time: number;
}

export const isDoubleTap = (last: Tap | null, next: Tap): boolean =>
  last !== null &&
  next.time - last.time <= DOUBLE_TAP_MS &&
  Math.hypot(next.at.x - last.at.x, next.at.y - last.at.y) <= DOUBLE_TAP_PX;

// 정렬·간격 맞춤 계산. 크기 재는 함수는 밖에서 받아 순수 함수로 둔다.
import type { LabelElement, LabelSize } from "@/model/types";

export interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type BoundsOf = (el: LabelElement) => Bounds;
export type Align = "left" | "centerX" | "right" | "top" | "centerY" | "bottom";
export type Axis = "x" | "y";

export function unionBounds(list: Bounds[]): Bounds {
  const x = Math.min(...list.map((b) => b.x));
  const y = Math.min(...list.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...list.map((b) => b.x + b.width)) - x,
    height: Math.max(...list.map((b) => b.y + b.height)) - y,
  };
}

function offsetFor(align: Align, b: Bounds, ref: Bounds): { dx: number; dy: number } {
  switch (align) {
    case "left":
      return { dx: ref.x - b.x, dy: 0 };
    case "centerX":
      return { dx: ref.x + ref.width / 2 - (b.x + b.width / 2), dy: 0 };
    case "right":
      return { dx: ref.x + ref.width - (b.x + b.width), dy: 0 };
    case "top":
      return { dx: 0, dy: ref.y - b.y };
    case "centerY":
      return { dx: 0, dy: ref.y + ref.height / 2 - (b.y + b.height / 2) };
    case "bottom":
      return { dx: 0, dy: ref.y + ref.height - (b.y + b.height) };
  }
}

const move = (el: LabelElement, dx: number, dy: number): LabelElement => ({
  ...el,
  x: Math.round(el.x + dx),
  y: Math.round(el.y + dy),
});

/** 하나면 라벨에, 여러 개면 선택한 것들의 바깥 상자에 맞춘다. 잠긴 요소는 기준에만 넣고 옮기지 않는다 */
export function alignElements(
  elements: LabelElement[],
  ids: string[],
  align: Align,
  label: LabelSize,
  boundsOf: BoundsOf,
): LabelElement[] {
  const picked = elements.filter((el) => ids.includes(el.id));
  if (picked.length === 0) return elements;
  const ref =
    picked.length === 1
      ? { x: 0, y: 0, width: label.widthDots, height: label.heightDots }
      : unionBounds(picked.map(boundsOf));
  return elements.map((el) => {
    if (!ids.includes(el.id) || el.locked) return el;
    const { dx, dy } = offsetFor(align, boundsOf(el), ref);
    return move(el, dx, dy);
  });
}

/** 양 끝 요소는 두고 사이 간격을 같게 한다. 셋 미만이면 그대로 */
export function distributeElements(
  elements: LabelElement[],
  ids: string[],
  axis: Axis,
  boundsOf: BoundsOf,
): LabelElement[] {
  const size = axis === "x" ? "width" : "height";
  const items = elements
    .filter((el) => ids.includes(el.id))
    .map((el) => ({ el, b: boundsOf(el) }))
    .sort((p, q) => p.b[axis] + p.b[size] / 2 - (q.b[axis] + q.b[size] / 2));
  if (items.length < 3) return elements;

  const first = items[0].b;
  const last = items[items.length - 1].b;
  const span = last[axis] + last[size] - first[axis];
  const gap = (span - items.reduce((sum, { b }) => sum + b[size], 0)) / (items.length - 1);

  const moved = new Map<string, LabelElement>();
  let cursor = first[axis];
  for (const { el, b } of items) {
    const delta = cursor - b[axis];
    if (!el.locked) {
      moved.set(el.id, axis === "x" ? move(el, delta, 0) : move(el, 0, delta));
    }
    cursor += b[size] + gap;
  }
  return elements.map((el) => moved.get(el.id) ?? el);
}

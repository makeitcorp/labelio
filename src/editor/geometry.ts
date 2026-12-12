// 요소의 크기와 위치 계산. 그리기·선택·스냅·크기조절이 전부 이 값을 쓴다.
//
// 좌표 약속: (x, y)는 회전과 상관없이 "화면에 보이는 바깥 상자의 왼쪽 위"다.
// 선만 예외로 (x, y)가 시작점이다.
import Konva from "konva";
import type { LabelElement, LineElement, Rotation, TextElement } from "../model/types";
import { assetsVersion, fontFamilyCss, fontStyleCss } from "./assets";
import { qrModuleCount } from "./qr";

export interface Point {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

/** 반전 글자는 검은 바탕이 글자에 딱 붙지 않게 여백을 둔다 */
export function textPadding(el: TextElement): number {
  return el.invert ? Math.round(el.fontSize * 0.15) : 0;
}

/** 폭이 한 글자보다 좁으면 Konva가 글자를 통째로 안 그려서 최소 폭을 둔다 */
export function textBoxWidth(el: TextElement): number | undefined {
  if (el.width === undefined) return undefined;
  return Math.max(Math.round(el.width), Math.ceil(el.fontSize * 1.2) + textPadding(el) * 2);
}

/** 화면과 인쇄가 같은 값으로 글자를 놓도록 Konva.Text 속성을 한곳에서 만든다 */
export function textConfig(el: TextElement) {
  return {
    text: el.text,
    fontFamily: fontFamilyCss(el.fontFamily),
    fontSize: el.fontSize,
    fontStyle: fontStyleCss(el),
    align: el.align,
    width: textBoxWidth(el),
    padding: textPadding(el),
    lineHeight: el.lineHeight,
    letterSpacing: el.letterSpacing,
    wrap: "word" as const,
  };
}

const MEASURE_LIMIT = 500;
const measured = new Map<string, Size>();
let measuredVersion = -1;

function measureText(el: TextElement): Size {
  // 글꼴이 새로 준비되면 전에 잰 크기는 틀린 값이다
  if (measuredVersion !== assetsVersion()) {
    measured.clear();
    measuredVersion = assetsVersion();
  }
  const config = textConfig(el);
  const key = JSON.stringify(config);
  const cached = measured.get(key);
  if (cached) return cached;
  const node = new Konva.Text(config);
  const size = {
    width: Math.max(1, Math.ceil(node.width())),
    height: Math.max(1, Math.ceil(node.height())),
  };
  node.destroy();
  if (measured.size >= MEASURE_LIMIT) measured.clear();
  measured.set(key, size);
  return size;
}

/** 회전하기 전 크기 */
export function localSize(el: Exclude<LabelElement, LineElement>): Size {
  switch (el.type) {
    case "text":
      return measureText(el);
    case "qr": {
      const side = qrModuleCount(el) * el.moduleSize;
      return { width: side, height: side };
    }
    case "rect":
    case "image":
      return {
        width: Math.max(1, Math.round(el.width)),
        height: Math.max(1, Math.round(el.height)),
      };
  }
}

export const isSideways = (r: Rotation) => r === 90 || r === 270;

/** 회전한 상자의 왼쪽 위가 (x, y)에 오도록 그룹 원점을 옮긴 값 */
export function groupOrigin(el: LabelElement, size: Size): Point {
  switch (el.rotation) {
    case 0:
      return { x: el.x, y: el.y };
    case 90:
      return { x: el.x + size.height, y: el.y };
    case 180:
      return { x: el.x + size.width, y: el.y + size.height };
    case 270:
      return { x: el.x, y: el.y + size.width };
  }
}

/** 회전을 적용한 선의 방향 */
export function lineVector(el: LineElement): Point {
  switch (el.rotation) {
    case 0:
      return { x: el.dx, y: el.dy };
    case 90:
      return { x: 0 - el.dy, y: el.dx };
    case 180:
      return { x: 0 - el.dx, y: 0 - el.dy };
    case 270:
      return { x: el.dy, y: 0 - el.dx };
  }
}

/**
 * 선을 이루는 다각형의 꼭짓점 (라벨 좌표).
 * 두께는 가로에 가까운 선이면 아래로, 세로에 가까우면 오른쪽으로 붙는다.
 * 가운데 정렬로 그리면 홀수 두께에서 가장자리가 반 도트에 걸려 흐려진다.
 */
export function linePolygon(el: LineElement): Point[] {
  const v = lineVector(el);
  const t = Math.max(1, Math.round(el.thickness));
  const { x, y } = el;
  if (v.x === 0 && v.y === 0) return rectPoints(x, y, t, t);
  if (v.y === 0) return rectPoints(x, y, v.x, t);
  if (v.x === 0) return rectPoints(x, y, t, v.y);
  const len = Math.hypot(v.x, v.y);
  const nx = ((0 - v.y) / len) * (t / 2);
  const ny = (v.x / len) * (t / 2);
  const flat = Math.abs(v.x) >= Math.abs(v.y);
  const cx = x + (flat ? 0 : t / 2);
  const cy = y + (flat ? t / 2 : 0);
  return [
    { x: cx + nx, y: cy + ny },
    { x: cx + v.x + nx, y: cy + v.y + ny },
    { x: cx + v.x - nx, y: cy + v.y - ny },
    { x: cx - nx, y: cy - ny },
  ];
}

function rectPoints(x: number, y: number, w: number, h: number): Point[] {
  return [
    { x, y },
    { x: x + w, y },
    { x: x + w, y: y + h },
    { x, y: y + h },
  ];
}

/** 화면에 보이는 바깥 상자 (회전 반영, 라벨 좌표, 정수 도트) */
export function elementBounds(el: LabelElement): Box {
  if (el.type === "line") {
    const pts = linePolygon(el);
    const x = Math.floor(Math.min(...pts.map((p) => p.x)));
    const y = Math.floor(Math.min(...pts.map((p) => p.y)));
    return {
      x,
      y,
      width: Math.ceil(Math.max(...pts.map((p) => p.x))) - x,
      height: Math.ceil(Math.max(...pts.map((p) => p.y))) - y,
    };
  }
  const size = localSize(el);
  return isSideways(el.rotation)
    ? { x: el.x, y: el.y, width: size.height, height: size.width }
    : { x: el.x, y: el.y, width: size.width, height: size.height };
}

export function unionBox(boxes: Box[]): Box | null {
  if (boxes.length === 0) return null;
  const x = Math.min(...boxes.map((b) => b.x));
  const y = Math.min(...boxes.map((b) => b.y));
  return {
    x,
    y,
    width: Math.max(...boxes.map((b) => b.x + b.width)) - x,
    height: Math.max(...boxes.map((b) => b.y + b.height)) - y,
  };
}

export function intersects(a: Box, b: Box): boolean {
  return (
    a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
  );
}

export function containsPoint(b: Box, p: Point, pad = 0): boolean {
  return (
    p.x >= b.x - pad && p.x <= b.x + b.width + pad && p.y >= b.y - pad && p.y <= b.y + b.height + pad
  );
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / len2));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
}

export function hitElement(el: LabelElement, p: Point, tolerance: number): boolean {
  if (el.type === "line") {
    const v = lineVector(el);
    if (v.x === 0 || v.y === 0) return containsPoint(elementBounds(el), p, tolerance);
    const [a, b, c, d] = linePolygon(el);
    const start = { x: (a.x + d.x) / 2, y: (a.y + d.y) / 2 };
    const end = { x: (b.x + c.x) / 2, y: (b.y + c.y) / 2 };
    return distanceToSegment(p, start, end) <= el.thickness / 2 + tolerance;
  }
  const box = elementBounds(el);
  if (!containsPoint(box, p, tolerance)) return false;
  if (el.type === "rect" && !el.filled) {
    // 테두리만 있는 상자는 속을 눌러도 안쪽 요소를 고를 수 있어야 한다
    const inset = el.strokeWidth + tolerance;
    const inner = {
      x: box.x + inset,
      y: box.y + inset,
      width: box.width - inset * 2,
      height: box.height - inset * 2,
    };
    return inner.width <= 0 || inner.height <= 0 || !containsPoint(inner, p);
  }
  return true;
}

/** 그 자리에서 맨 위에 있는 요소. 숨김·잠금은 건너뛴다 */
export function hitTest(
  elements: LabelElement[],
  p: Point,
  tolerance: number,
): LabelElement | null {
  for (let i = elements.length - 1; i >= 0; i--) {
    const el = elements[i];
    if (el.hidden || el.locked) continue;
    if (hitElement(el, p, tolerance)) return el;
  }
  return null;
}

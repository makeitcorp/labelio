// 요소의 크기와 위치 계산. 그리기·선택·스냅·크기조절이 전부 이 값을 쓴다.
//
// 좌표 약속: (x, y)는 회전과 상관없이 "화면에 보이는 바깥 상자의 왼쪽 위"다.
// 선만 예외로 (x, y)가 시작점이다.
import Konva from "konva";
import { DEFAULT_FONT } from "../model/defaults";
import type {
  BarcodeElement,
  LabelElement,
  LineElement,
  Rotation,
  TextElement,
} from "../model/types";
import { assetsVersion, fontFamilyCss, fontStyleCss } from "./assets";
import { barcodeModules } from "./barcode";
import { fitFontSize } from "./fit";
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
const paddingFor = (el: TextElement, fontSize: number) =>
  el.invert ? Math.round(fontSize * 0.15) : 0;

const textConfigAt = (el: TextElement, fontSize: number, width: number | undefined) => ({
  text: el.text,
  fontFamily: fontFamilyCss(el.fontFamily),
  fontSize,
  fontStyle: fontStyleCss(el),
  align: el.align,
  width,
  padding: paddingFor(el, fontSize),
  lineHeight: el.lineHeight,
  letterSpacing: el.letterSpacing,
  wrap: "word" as const,
});

export type TextConfig = ReturnType<typeof textConfigAt>;

interface TextLayout {
  config: TextConfig;
  size: Size;
  /** 자동 줄임을 켰는데 최소 크기로도 안 들어감 */
  overflow: boolean;
}

/** 폭이 한 글자보다 좁으면 Konva가 글자를 통째로 안 그려서 최소 폭을 둔다 */
function safeWidth(el: TextElement, fontSize: number): number | undefined {
  if (el.width === undefined) return undefined;
  return Math.max(Math.round(el.width), Math.ceil(fontSize * 1.2) + paddingFor(el, fontSize) * 2);
}

const visibleLength = (text: string) => text.replace(/[\s\u00AD\u200B]/g, "").length;

function fitsBox(el: TextElement, fontSize: number, width: number, maxLines: number): boolean {
  const node = new Konva.Text(textConfigAt(el, fontSize, width));
  const lines = node.textArr;
  // 한 글자도 안 들어가는 폭이면 Konva가 나머지를 버린다. 줄 수만 보면 들어간 것으로 보인다
  const complete =
    lines.reduce((sum, line) => sum + visibleLength(line.text), 0) >= visibleLength(el.text);
  node.destroy();
  return complete && lines.length <= maxLines;
}

function layoutText(el: TextElement): TextLayout {
  let config: TextConfig;
  let overflow = false;
  if (el.fit && el.width !== undefined) {
    const { minFontSize, maxLines } = el.fit;
    const width = Math.max(1, Math.round(el.width));
    const fitted = fitFontSize(el.fontSize, minFontSize, (size) =>
      fitsBox(el, size, width, Math.max(1, maxLines)),
    );
    overflow = fitted.overflow;
    config = textConfigAt(el, fitted.fontSize, overflow ? safeWidth(el, fitted.fontSize) : width);
  } else {
    config = textConfigAt(el, el.fontSize, safeWidth(el, el.fontSize));
  }
  const node = new Konva.Text(config);
  const size = {
    width: Math.max(1, Math.ceil(node.width())),
    height: Math.max(1, Math.ceil(node.height())),
  };
  node.destroy();
  return { config, size, overflow };
}

const LAYOUT_LIMIT = 5000;
const layouts = new Map<string, TextLayout>();
let layoutsVersion = -1;

/** 화면, 인쇄, 검사가 모두 이 결과를 쓴다. 자동 줄임으로 정해진 글자 크기도 여기서만 나온다 */
function textLayout(el: TextElement): TextLayout {
  // 글꼴이 새로 준비되면 전에 잰 크기는 틀린 값이다
  if (layoutsVersion !== assetsVersion()) {
    layouts.clear();
    layoutsVersion = assetsVersion();
  }
  const key = JSON.stringify([
    el.text,
    el.fontFamily,
    el.fontSize,
    el.fontWeight,
    el.italic,
    el.align,
    el.width,
    el.lineHeight,
    el.letterSpacing,
    el.invert,
    el.fit?.minFontSize,
    el.fit?.maxLines,
  ]);
  const cached = layouts.get(key);
  if (cached) return cached;
  const layout = layoutText(el);
  if (layouts.size >= LAYOUT_LIMIT) layouts.clear();
  layouts.set(key, layout);
  return layout;
}

/** 실제로 그릴 Konva.Text 속성. 자동 줄임이 반영된 크기다 */
export const textConfig = (el: TextElement): TextConfig => textLayout(el).config;

export const textOverflows = (el: TextElement): boolean => textLayout(el).overflow;

/** 막대 아래 글자가 차지하는 높이 */
export const barcodeTextHeight = (el: BarcodeElement): number =>
  el.showText ? Math.ceil(el.textSize * 1.2) : 0;

/** 막대 아래 글자. 막대보다 넓으면 글자를 줄여 상자 밖으로 나가지 않게 한다 */
export function barcodeTextConfig(el: BarcodeElement, text: string): TextConfig {
  return textConfig({
    id: el.id,
    type: "text",
    x: 0,
    y: 0,
    rotation: 0,
    text,
    fontFamily: DEFAULT_FONT,
    fontSize: el.textSize,
    fontWeight: 600,
    italic: false,
    align: "center",
    width: localSize(el).width,
    lineHeight: 1.2,
    letterSpacing: 0,
    invert: false,
    fit: { minFontSize: 6, maxLines: 1 },
  });
}

/** 회전하기 전 크기 */
export function localSize(el: Exclude<LabelElement, LineElement>): Size {
  switch (el.type) {
    case "text":
      return textLayout(el).size;
    case "qr": {
      const side = qrModuleCount(el) * el.moduleSize;
      return { width: side, height: side };
    }
    case "barcode":
      return {
        width: barcodeModules(el) * Math.max(1, Math.round(el.moduleWidth)),
        height: Math.max(1, Math.round(el.height)) + barcodeTextHeight(el),
      };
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

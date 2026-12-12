// 손잡이를 끌었을 때 요소가 어떻게 바뀌는지. 종류마다 뜻이 다르다.
// 항상 "끌기 시작할 때의 요소 + 지금까지 움직인 거리"로 계산해서 반올림이 쌓이지 않는다.
import type { BarcodeElement, LabelElement, LineElement, QrElement, TextElement } from "../model/types";
import { barcodeModules } from "./barcode";
import { barcodeTextHeight, elementBounds, isSideways, lineVector, type Box, type Point } from "./geometry";
import { qrModuleCount } from "./qr";
import { snapOffset, type SnapLines } from "./snap";

export interface Handle {
  id: string;
  /** 상자의 어느 쪽인지 (-1 왼쪽·위, 0 가운데, 1 오른쪽·아래). 선은 sx만 쓴다 */
  sx: -1 | 0 | 1;
  sy: -1 | 0 | 1;
}

const CORNERS: Handle[] = [
  { id: "nw", sx: -1, sy: -1 },
  { id: "ne", sx: 1, sy: -1 },
  { id: "se", sx: 1, sy: 1 },
  { id: "sw", sx: -1, sy: 1 },
];
const SIDES_X: Handle[] = [
  { id: "w", sx: -1, sy: 0 },
  { id: "e", sx: 1, sy: 0 },
];
const SIDES_Y: Handle[] = [
  { id: "n", sx: 0, sy: -1 },
  { id: "s", sx: 0, sy: 1 },
];
const LINE_ENDS: Handle[] = [
  { id: "start", sx: -1, sy: 0 },
  { id: "end", sx: 1, sy: 0 },
];

export function handlesFor(el: LabelElement): Handle[] {
  switch (el.type) {
    case "line":
      return LINE_ENDS;
    case "qr":
      return CORNERS;
    case "text":
      return [...CORNERS, ...(isSideways(el.rotation) ? SIDES_Y : SIDES_X)];
    case "barcode":
    case "rect":
    case "image":
      return [...CORNERS, ...SIDES_X, ...SIDES_Y];
  }
}

/** 손잡이 위치 (라벨 좌표). outset만큼 상자 바깥으로 뺀다 */
export function handlePoint(el: LabelElement, handle: Handle, outset: number): Point {
  if (el.type === "line") {
    const v = lineVector(el);
    return handle.id === "start" ? { x: el.x, y: el.y } : { x: el.x + v.x, y: el.y + v.y };
  }
  const b = elementBounds(el);
  return {
    x: b.x + (b.width * (handle.sx + 1)) / 2 + handle.sx * outset,
    y: b.y + (b.height * (handle.sy + 1)) / 2 + handle.sy * outset,
  };
}

export interface ResizeOptions {
  shift: boolean;
  /** null이면 붙지 않는다 */
  snap: { lines: SnapLines; tolerance: number } | null;
}

export type ResizePatch = Partial<LabelElement>;

const MIN_FONT = 6;
const MIN_BAR_HEIGHT = 8;

/** 끌기 시작할 때 요소와 움직인 거리(도트)로 바뀔 값만 돌려준다 */
export function resizeElement(
  el: LabelElement,
  handle: Handle,
  dx: number,
  dy: number,
  options: ResizeOptions,
): ResizePatch {
  switch (el.type) {
    case "line":
      return resizeLine(el, handle, dx, dy, options);
    case "qr":
      return resizeQr(el, handle, dx, dy);
    case "barcode":
      return resizeBarcode(el, handle, dx, dy, options);
    case "text":
      return handle.sx !== 0 && handle.sy !== 0
        ? resizeFont(el, handle, dx, dy)
        : resizeTextWidth(el, handle, dx, dy, options);
    case "rect":
    case "image": {
      const corner = handle.sx !== 0 && handle.sy !== 0;
      // 그림은 찌그러지지 않는 쪽이 기본, 상자는 자유로운 쪽이 기본
      const keepRatio = corner && (el.type === "image") !== options.shift;
      const box = keepRatio
        ? scaleBox(elementBounds(el), handle, dx, dy)
        : stretchBox(elementBounds(el), handle, dx, dy, options);
      return isSideways(el.rotation)
        ? { x: box.x, y: box.y, width: box.height, height: box.width }
        : box;
    }
  }
}

/** 끈 거리를 대각선 방향으로 투영한 배율 */
function diagonalScale(b: Box, handle: Handle, dx: number, dy: number): number {
  return (
    1 +
    (dx * handle.sx * b.width + dy * handle.sy * b.height) /
      (b.width * b.width + b.height * b.height)
  );
}

/** 끄는 손잡이의 반대쪽이 제자리에 있도록 왼쪽 위를 정한다 */
function anchorBox(before: Box, handle: Handle, width: number, height: number): Box {
  return {
    x: handle.sx < 0 ? before.x + before.width - width : before.x,
    y: handle.sy < 0 ? before.y + before.height - height : before.y,
    width,
    height,
  };
}

function scaleBox(b: Box, handle: Handle, dx: number, dy: number): Box {
  const s = Math.max(0, diagonalScale(b, handle, dx, dy));
  return anchorBox(
    b,
    handle,
    Math.max(1, Math.round(b.width * s)),
    Math.max(1, Math.round(b.height * s)),
  );
}

function stretchBox(b: Box, handle: Handle, dx: number, dy: number, options: ResizeOptions): Box {
  const grow = (size: number, start: number, sign: number, delta: number, lines?: number[]) => {
    if (sign === 0) return size;
    const edge = (sign < 0 ? start : start + size) + Math.round(delta);
    const snapped =
      edge + (lines && options.snap ? snapOffset([edge], lines, options.snap.tolerance) : 0);
    return Math.max(1, Math.round(sign < 0 ? start + size - snapped : snapped - start));
  };
  return anchorBox(
    b,
    handle,
    grow(b.width, b.x, handle.sx, dx, options.snap?.lines.x),
    grow(b.height, b.y, handle.sy, dy, options.snap?.lines.y),
  );
}

function resizeQr(el: QrElement, handle: Handle, dx: number, dy: number): ResizePatch {
  const b = elementBounds(el);
  const count = qrModuleCount(el);
  const side = b.width * diagonalScale(b, handle, dx, dy);
  const moduleSize = Math.max(1, Math.round(side / count));
  const { x, y } = anchorBox(b, handle, moduleSize * count, moduleSize * count);
  return { x, y, moduleSize };
}

function resizeBarcode(
  el: BarcodeElement,
  handle: Handle,
  dx: number,
  dy: number,
  options: ResizeOptions,
): ResizePatch {
  const b = elementBounds(el);
  const box = stretchBox(b, handle, dx, dy, options);
  const sideways = isSideways(el.rotation);
  const patch = {
    // 막대 폭이 소수면 읽히지 않는다. 폭은 칸 수의 배수로만 바뀐다
    moduleWidth: Math.max(
      1,
      Math.round((sideways ? box.height : box.width) / barcodeModules(el)),
    ),
    height: Math.max(
      MIN_BAR_HEIGHT,
      (sideways ? box.width : box.height) - barcodeTextHeight(el),
    ),
  };
  const after = elementBounds({ ...el, ...patch });
  const { x, y } = anchorBox(b, handle, after.width, after.height);
  return { ...patch, x, y };
}

/** 자동 줄임이 켜져 있으면 fontSize는 최대 크기다. 줄어든 글자도 상자와 같은 비율로 따라온다 */
function resizeFont(el: TextElement, handle: Handle, dx: number, dy: number): ResizePatch {
  const b = elementBounds(el);
  const fontSize = Math.max(MIN_FONT, Math.round(el.fontSize * diagonalScale(b, handle, dx, dy)));
  const ratio = fontSize / el.fontSize;
  const patch = {
    fontSize,
    letterSpacing: Math.round(el.letterSpacing * ratio),
    ...(el.width === undefined ? {} : { width: Math.round(el.width * ratio) }),
    ...(el.fit && el.fit.minFontSize > fontSize
      ? { fit: { ...el.fit, minFontSize: fontSize } }
      : {}),
  };
  const after = elementBounds({ ...el, ...patch });
  const { x, y } = anchorBox(b, handle, after.width, after.height);
  return { ...patch, x, y };
}

function resizeTextWidth(
  el: TextElement,
  handle: Handle,
  dx: number,
  dy: number,
  options: ResizeOptions,
): ResizePatch {
  const b = elementBounds(el);
  const stretched = stretchBox(b, handle, dx, dy, options);
  const width = Math.max(
    Math.ceil((el.fit ? Math.min(el.fit.minFontSize, el.fontSize) : el.fontSize) * 1.5),
    isSideways(el.rotation) ? stretched.height : stretched.width,
  );
  const after = elementBounds({ ...el, width });
  // 줄 수가 바뀌면 글의 첫 줄이 있는 쪽을 고정한다
  const firstLineAtFarSide = el.rotation === 90 || el.rotation === 180;
  const anchor: Handle = isSideways(el.rotation)
    ? { ...handle, sx: firstLineAtFarSide ? -1 : 1 }
    : { ...handle, sy: firstLineAtFarSide ? -1 : 1 };
  const { x, y } = anchorBox(b, anchor, after.width, after.height);
  return { width, x, y };
}

function resizeLine(
  el: LineElement,
  handle: Handle,
  dx: number,
  dy: number,
  { snap, shift }: ResizeOptions,
): ResizePatch {
  const v = lineVector(el);
  const start = { x: el.x, y: el.y };
  const end = { x: el.x + v.x, y: el.y + v.y };
  const isStart = handle.id === "start";
  const fixed = isStart ? end : start;
  const moving = isStart ? start : end;
  const p = { x: Math.round(moving.x + dx), y: Math.round(moving.y + dy) };
  if (snap) {
    p.x += snapOffset([p.x], snap.lines.x, snap.tolerance);
    p.y += snapOffset([p.y], snap.lines.y, snap.tolerance);
  }
  // 거의 가로·세로면 똑바로 편다. Shift를 누르면 항상
  const ax = Math.abs(p.x - fixed.x);
  const ay = Math.abs(p.y - fixed.y);
  if (shift || (snap && Math.min(ax, ay) <= snap.tolerance)) {
    if (ax >= ay) p.y = fixed.y;
    else p.x = fixed.x;
  }
  const a = isStart ? p : fixed;
  const b = isStart ? fixed : p;
  // 끌어서 만든 방향 자체가 최종 방향이므로 회전은 푼다
  return { x: a.x, y: a.y, dx: b.x - a.x, dy: b.y - a.y, rotation: 0 };
}

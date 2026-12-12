import type { LabelDoc, LabelElement, Rotation } from "@/model/types";
import { mmToDots } from "@/model/units";
import { clamp } from "./number";

export const DPI_OPTIONS = [200, 203, 300, 600];
export const LABEL_MM = { min: 5, max: 300 };

/** units.ts의 관례(200·203dpi는 1mm = 8도트)를 그대로 따르는 1mm당 도트 수 */
const perMm = (dpi: number) => mmToDots(10000, dpi) / 10000;

function scaleElement(el: LabelElement, k: number): LabelElement {
  const px = (n: number) => Math.round(n * k);
  // 얇은 선이나 작은 칸이 0도트가 되어 사라지지 않게
  const atLeast1 = (n: number) => (n === 0 ? 0 : Math.max(1, px(n)));
  const base = { x: px(el.x), y: px(el.y) };
  switch (el.type) {
    case "text":
      return {
        ...el,
        ...base,
        fontSize: atLeast1(el.fontSize),
        letterSpacing: px(el.letterSpacing),
        ...(el.width === undefined ? {} : { width: atLeast1(el.width) }),
        ...(el.fit ? { fit: { ...el.fit, minFontSize: atLeast1(el.fit.minFontSize) } } : {}),
      };
    case "qr":
      return { ...el, ...base, moduleSize: atLeast1(el.moduleSize) };
    case "barcode":
      return {
        ...el,
        ...base,
        moduleWidth: atLeast1(el.moduleWidth),
        height: atLeast1(el.height),
        textSize: atLeast1(el.textSize),
      };
    case "line":
      return { ...el, ...base, dx: px(el.dx), dy: px(el.dy), thickness: atLeast1(el.thickness) };
    case "rect":
      return {
        ...el,
        ...base,
        width: atLeast1(el.width),
        height: atLeast1(el.height),
        strokeWidth: atLeast1(el.strokeWidth),
        cornerRadius: px(el.cornerRadius),
      };
    case "image":
      return { ...el, ...base, width: atLeast1(el.width), height: atLeast1(el.height) };
  }
}

/** 라벨 크기를 mm로 바꾼다. 요소는 건드리지 않는다 */
export function resizeLabel(doc: LabelDoc, widthMm: number, heightMm: number): LabelDoc {
  const toDots = (mm: number) =>
    mmToDots(clamp(mm, LABEL_MM.min, LABEL_MM.max), doc.label.dpi);
  return {
    ...doc,
    label: { ...doc.label, widthDots: toDots(widthMm), heightDots: toDots(heightMm) },
  };
}

/** 해상도를 바꾼다. 인쇄했을 때의 실제 크기가 그대로이도록 라벨과 요소를 같이 늘리거나 줄인다 */
export function changeDpi(doc: LabelDoc, dpi: number): LabelDoc {
  const k = perMm(dpi) / perMm(doc.label.dpi);
  return {
    ...doc,
    label: {
      ...doc.label,
      widthDots: Math.round(doc.label.widthDots * k),
      heightDots: Math.round(doc.label.heightDots * k),
      dpi,
    },
    elements: k === 1 ? doc.elements : doc.elements.map((el) => scaleElement(el, k)),
  };
}

/** 라벨의 가로와 세로를 맞바꾼다. 요소는 건드리지 않는다 */
export function swapLabel(doc: LabelDoc): LabelDoc {
  const { widthDots, heightDots } = doc.label;
  return { ...doc, label: { ...doc.label, widthDots: heightDots, heightDots: widthDots } };
}

/** 0도는 값을 지운다. 방향을 안 쓰는 양식 파일은 전과 같게 남는다 */
export function setPrintRotation(doc: LabelDoc, rotation: Rotation): LabelDoc {
  const { printRotation: _, ...label } = doc.label;
  return { ...doc, label: rotation === 0 ? label : { ...label, printRotation: rotation } };
}

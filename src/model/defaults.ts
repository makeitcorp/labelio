import type {
  ElementType,
  LabelDoc,
  LabelElement,
  LabelSize,
} from "./types";
import { mmToDots } from "./units";

export const DEFAULT_FONT = "Apple SD Gothic Neo";

export interface LabelPreset {
  name: string;
  widthMm: number;
  heightMm: number;
  dpi: number;
}

export const LABEL_PRESETS: LabelPreset[] = [
  { name: "60 x 40 mm", widthMm: 60, heightMm: 40, dpi: 203 },
  { name: "50 x 30 mm", widthMm: 50, heightMm: 30, dpi: 203 },
  { name: "40 x 30 mm", widthMm: 40, heightMm: 30, dpi: 203 },
  { name: "80 x 45 mm", widthMm: 80, heightMm: 45, dpi: 203 },
  { name: "100 x 50 mm", widthMm: 100, heightMm: 50, dpi: 203 },
  { name: "100 x 150 mm", widthMm: 100, heightMm: 150, dpi: 203 },
];

export function presetToSize(p: LabelPreset): LabelSize {
  return {
    widthDots: mmToDots(p.widthMm, p.dpi),
    heightDots: mmToDots(p.heightMm, p.dpi),
    dpi: p.dpi,
  };
}

export function newId(): string {
  return crypto.randomUUID().slice(0, 8);
}

export function newDoc(): LabelDoc {
  return {
    version: 1,
    name: "새 라벨",
    label: presetToSize(LABEL_PRESETS[0]),
    mono: { threshold: 128, dither: false },
    elements: [],
  };
}

/** 새 요소의 기본값. (x, y)는 놓을 위치 */
export function newElement(type: ElementType, x: number, y: number): LabelElement {
  const base = { id: newId(), x, y, rotation: 0 as const };
  switch (type) {
    case "text":
      return {
        ...base,
        type,
        text: "글자",
        fontFamily: DEFAULT_FONT,
        fontSize: 40,
        fontWeight: 700,
        italic: false,
        align: "left",
        lineHeight: 1.2,
        letterSpacing: 0,
        invert: false,
      };
    case "qr":
      return { ...base, type, content: "https://example.com", moduleSize: 5, ecc: "M" };
    case "barcode":
      return {
        ...base,
        type,
        value: "12345678",
        format: "CODE128",
        moduleWidth: 2,
        height: 80,
        showText: true,
        textSize: 22,
      };
    case "line":
      return { ...base, type, dx: 160, dy: 0, thickness: 3 };
    case "rect":
      return {
        ...base,
        type,
        width: 160,
        height: 100,
        strokeWidth: 3,
        filled: false,
        cornerRadius: 0,
      };
    case "image":
      return { ...base, type, width: 120, height: 120, src: "" };
  }
}

import { newId } from "@/model/defaults";
import type {
  BarcodeFormat,
  LabelDoc,
  LabelElement,
  MergeSettings,
  Rotation,
  TextFit,
} from "@/model/types";

// 캔버스와 ZPL이 감당하는 크기. 손상된 파일이 앱을 멈추게 하지 않도록 막는다
const MAX_LABEL_DOTS = 16384;
const MAX_POS = 100_000;
const ROTATIONS: readonly Rotation[] = [0, 90, 180, 270];
const BARCODES: readonly BarcodeFormat[] = ["CODE128", "EAN13", "EAN8", "UPC", "CODE39", "ITF"];

type Obj = Record<string, unknown>;

const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);

function obj(v: unknown, where: string): Obj {
  if (!isObj(v)) throw new Error(`${where} 정보가 없습니다`);
  return v;
}

function str(o: Obj, key: string, where: string): string {
  const v = o[key];
  if (typeof v !== "string") throw new Error(`${where}의 ${key} 값이 잘못되었습니다`);
  return v;
}

function num(o: Obj, key: string, where: string, min = -MAX_POS, max = MAX_POS): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isFinite(v)) {
    throw new Error(`${where}의 ${key} 값이 잘못되었습니다`);
  }
  return Math.min(max, Math.max(min, v));
}

const int = (...args: Parameters<typeof num>) => Math.round(num(...args));

function bool(o: Obj, key: string, where: string): boolean {
  const v = o[key];
  if (typeof v !== "boolean") throw new Error(`${where}의 ${key} 값이 잘못되었습니다`);
  return v;
}

function oneOf<T>(o: Obj, key: string, where: string, allowed: readonly T[]): T {
  const v = o[key] as T;
  if (!allowed.includes(v)) throw new Error(`${where}의 ${key} 값이 잘못되었습니다`);
  return v;
}

function size(o: Obj, key: string): number {
  const v = o[key];
  if (typeof v !== "number" || !Number.isFinite(v) || v < 1 || v > MAX_LABEL_DOTS) {
    throw new Error(`라벨 크기(${key}) 값이 잘못되었습니다`);
  }
  return Math.round(v);
}

function parseFit(raw: unknown, where: string): TextFit {
  const o = obj(raw, `${where}의 자동 줄임`);
  return {
    minFontSize: int(o, "minFontSize", where, 1, MAX_LABEL_DOTS),
    maxLines: int(o, "maxLines", where, 1, 1000),
  };
}

function parseMerge(raw: unknown): MergeSettings {
  const where = "데이터 연결";
  const o = obj(raw, where);
  const columnOf = obj(o.columnOf, where);
  return {
    columnOf: Object.fromEntries(
      Object.keys(columnOf).map((name) => [name, str(columnOf, name, where)]),
    ),
    ...(o.copiesColumn == null ? {} : { copiesColumn: str(o, "copiesColumn", where) }),
  };
}

function parseElement(raw: unknown, index: number, usedIds: Set<string>): LabelElement {
  const where = `${index + 1}번째 요소`;
  const o = obj(raw, where);

  let id = typeof o.id === "string" ? o.id : "";
  // id가 겹치면 선택·수정이 여러 요소에 한꺼번에 걸린다
  if (!id || usedIds.has(id)) id = newId();
  usedIds.add(id);

  const base = {
    id,
    x: int(o, "x", where),
    y: int(o, "y", where),
    rotation: oneOf(o, "rotation", where, ROTATIONS),
    ...(typeof o.name === "string" ? { name: o.name } : {}),
    ...(typeof o.locked === "boolean" ? { locked: o.locked } : {}),
    ...(typeof o.hidden === "boolean" ? { hidden: o.hidden } : {}),
  };

  switch (o.type) {
    case "text":
      return {
        ...base,
        type: "text",
        text: str(o, "text", where),
        fontFamily: str(o, "fontFamily", where),
        fontSize: int(o, "fontSize", where, 1, MAX_LABEL_DOTS),
        fontWeight: int(o, "fontWeight", where, 100, 900),
        italic: bool(o, "italic", where),
        align: oneOf(o, "align", where, ["left", "center", "right"] as const),
        ...(o.width == null ? {} : { width: int(o, "width", where, 1) }),
        lineHeight: num(o, "lineHeight", where, 0.1, 10),
        letterSpacing: num(o, "letterSpacing", where),
        invert: bool(o, "invert", where),
        ...(o.fit == null ? {} : { fit: parseFit(o.fit, where) }),
      };
    case "qr":
      return {
        ...base,
        type: "qr",
        content: str(o, "content", where),
        moduleSize: int(o, "moduleSize", where, 1, 1000),
        ecc: oneOf(o, "ecc", where, ["L", "M", "Q", "H"] as const),
      };
    case "barcode":
      return {
        ...base,
        type: "barcode",
        value: str(o, "value", where),
        format: oneOf(o, "format", where, BARCODES),
        moduleWidth: int(o, "moduleWidth", where, 1, 1000),
        height: int(o, "height", where, 1, MAX_LABEL_DOTS),
        showText: bool(o, "showText", where),
        textSize: int(o, "textSize", where, 1, MAX_LABEL_DOTS),
      };
    case "line":
      return {
        ...base,
        type: "line",
        dx: int(o, "dx", where),
        dy: int(o, "dy", where),
        thickness: int(o, "thickness", where, 1),
      };
    case "rect":
      return {
        ...base,
        type: "rect",
        width: int(o, "width", where, 1),
        height: int(o, "height", where, 1),
        strokeWidth: int(o, "strokeWidth", where, 0),
        filled: bool(o, "filled", where),
        cornerRadius: int(o, "cornerRadius", where, 0),
      };
    case "image": {
      const src = str(o, "src", where);
      // 바깥 주소를 허용하면 파일을 여는 것만으로 외부에 요청이 나간다
      if (src && !/^data:image\//i.test(src)) {
        throw new Error(`${where}의 그림이 파일 안에 들어 있지 않습니다`);
      }
      return {
        ...base,
        type: "image",
        width: int(o, "width", where, 1),
        height: int(o, "height", where, 1),
        src,
      };
    }
    default:
      throw new Error(`${where}는 알 수 없는 종류입니다: ${String(o.type)}`);
  }
}

/** 파일 내용을 검증해 문서로 만든다. 잘못되면 사용자가 읽을 문구로 던진다 */
export function parseLabelDoc(text: string): LabelDoc {
  let raw: unknown;
  try {
    raw = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("라벨 파일이 아니거나 내용이 깨졌습니다");
  }
  if (!isObj(raw) || !("version" in raw)) throw new Error("라벨리오 라벨 파일이 아닙니다");
  if (raw.version !== 1) {
    throw new Error(`지원하지 않는 파일 버전입니다: ${String(raw.version)}`);
  }
  const label = obj(raw.label, "라벨 크기");
  const mono = obj(raw.mono, "흑백 변환");
  if (!Array.isArray(raw.elements)) throw new Error("요소 목록이 없습니다");

  const usedIds = new Set<string>();
  return {
    version: 1,
    name: str(raw, "name", "문서"),
    label: {
      widthDots: size(label, "widthDots"),
      heightDots: size(label, "heightDots"),
      dpi: num(label, "dpi", "라벨 크기", 50, 2400),
      ...(label.printRotation == null
        ? {}
        : { printRotation: oneOf(label, "printRotation", "라벨 크기", ROTATIONS) }),
    },
    mono: {
      threshold: int(mono, "threshold", "흑백 변환", 0, 255),
      dither: bool(mono, "dither", "흑백 변환"),
    },
    elements: raw.elements.map((el, i) => parseElement(el, i, usedIds)),
    ...(raw.merge == null ? {} : { merge: parseMerge(raw.merge) }),
  };
}

export const serializeLabelDoc = (doc: LabelDoc) => `${JSON.stringify(doc, null, 2)}\n`;

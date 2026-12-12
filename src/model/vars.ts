import type { LabelDoc, LabelElement, VarRow } from "./types";

const VAR_RE = /\{\{\s*([^{}\s][^{}]*?)\s*\}\}/g;

function templateOf(el: LabelElement): string | null {
  if (el.type === "text") return el.text;
  if (el.type === "qr") return el.content;
  if (el.type === "barcode") return el.value;
  return null;
}

/** 양식에 쓰인 변수 이름 (나온 순서, 중복 없음) */
export function collectVars(doc: LabelDoc): string[] {
  const names: string[] = [];
  for (const el of doc.elements) {
    const t = templateOf(el);
    if (!t) continue;
    for (const m of t.matchAll(VAR_RE)) {
      if (!names.includes(m[1])) names.push(m[1]);
    }
  }
  return names;
}

export function fillTemplate(template: string, row: VarRow): string {
  return template.replace(VAR_RE, (whole, name: string) =>
    Object.prototype.hasOwnProperty.call(row, name) ? row[name] : whole,
  );
}

/** 변수 값을 채운 새 문서를 돌려준다. 원본은 바꾸지 않는다 */
export function applyVars(doc: LabelDoc, row: VarRow): LabelDoc {
  return {
    ...doc,
    elements: doc.elements.map((el) => {
      if (el.type === "text") return { ...el, text: fillTemplate(el.text, row) };
      if (el.type === "qr") return { ...el, content: fillTemplate(el.content, row) };
      if (el.type === "barcode") return { ...el, value: fillTemplate(el.value, row) };
      return el;
    }),
  };
}

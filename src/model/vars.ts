import type { LabelDoc, LabelElement, VarRow } from "./types";

export const VAR_RE = /\{\{\s*([^{}\s][^{}]*?)\s*\}\}/g;

function templateOf(el: LabelElement): string | null {
  if (el.type === "text") return el.text;
  if (el.type === "qr") return el.content;
  if (el.type === "barcode") return el.value;
  return null;
}

/** 요소 하나에 쓰인 변수 이름 (나온 순서, 중복 없음) */
export function elementVars(el: LabelElement): string[] {
  const names: string[] = [];
  const t = templateOf(el);
  if (!t) return names;
  for (const m of t.matchAll(VAR_RE)) {
    if (!names.includes(m[1])) names.push(m[1]);
  }
  return names;
}

/** 양식에 쓰인 변수 이름 (나온 순서, 중복 없음) */
export function collectVars(doc: LabelDoc): string[] {
  const names: string[] = [];
  for (const el of doc.elements) {
    for (const name of elementVars(el)) {
      if (!names.includes(name)) names.push(name);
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

/**
 * 편집 화면용. 값이 빈 변수는 `{{이름}}` 그대로 둬서 자리가 사라지지 않게 한다.
 * 인쇄와 인쇄 미리보기는 applyVars를 쓴다.
 */
export function applyVarsForEdit(doc: LabelDoc, row: VarRow): LabelDoc {
  const shown: VarRow = {};
  for (const [name, value] of Object.entries(row)) {
    if (value.trim() !== "") shown[name] = value;
  }
  return applyVars(doc, shown);
}

import type { VarRow } from "@/model/types";

/** 한 번에 만들 수 있는 라벨 종류 수. 장마다 그림을 만들어 한꺼번에 넘기므로 끝이 있어야 한다 */
export const MAX_ROWS = 500;

/** text[open]이 여는 따옴표일 때 감싼 값과 끝 위치. 제대로 닫히지 않으면 null */
function readQuoted(text: string, open: number, delims: string) {
  let value = "";
  for (let i = open + 1; i < text.length; i++) {
    if (text[i] !== '"') {
      value += text[i];
      continue;
    }
    if (text[i + 1] === '"') {
      value += '"';
      i++;
      continue;
    }
    let end = i + 1;
    while (text[end] === " ") end++;
    // 닫힌 뒤에 글자가 이어지면 감싼 칸이 아니라 따옴표로 시작하는 보통 값이다
    const closed = end >= text.length || text[end] === "\n" || delims.includes(text[end]);
    return closed ? { value, end } : null;
  }
  return null;
}

/** 한 행을 읽는다. 따옴표로 감싼 칸 안의 줄바꿈과 구분자는 값이다 */
function readRecord(text: string, start: number, delims: string) {
  const cells: string[] = [];
  let hasTab = false;
  let pos = start;
  for (;;) {
    let first = pos;
    while (text[first] === " ") first++;
    const quoted = text[first] === '"' ? readQuoted(text, first, delims) : null;
    if (quoted) {
      cells.push(quoted.value);
      pos = quoted.end;
    } else {
      const from = pos;
      while (pos < text.length && text[pos] !== "\n" && !delims.includes(text[pos])) pos++;
      cells.push(text.slice(from, pos).trim());
    }
    if (pos >= text.length || text[pos] === "\n") return { cells, hasTab, end: pos };
    if (text[pos] === "\t") hasTab = true;
    pos++;
  }
}

/** 첫 행이 변수 이름들과 같으면(순서 무관) 그 열 순서, 아니면 null */
function headerOrder(cells: string[], vars: string[]): string[] | null {
  const names = cells.map((c) => c.trim());
  return names.length === vars.length && vars.every((v) => names.includes(v)) ? names : null;
}

export interface PasteResult {
  rows: VarRow[];
  /** 칸 수가 변수 수와 다른 행이 시작하는 줄 번호 (1부터) */
  mismatched: number[];
  /** 첫 행을 머리글로 보고 뺐는지 */
  hasHeader: boolean;
}

/** 붙여넣은 글을 행마다 한 장으로 읽는다. 변수가 하나면 쉼표도 값의 일부로 본다 */
export function parsePaste(input: string, vars: string[]): PasteResult {
  const text = input.replace(/\r\n?/g, "\n");
  const rows: VarRow[] = [];
  const mismatched: number[] = [];
  let order: string[] | null = null;
  let isFirst = true;
  let line = 1;

  for (let pos = 0; pos < text.length; ) {
    // 따옴표 밖에 탭이 있으면 탭으로 나눈 행이다. 그 행의 쉼표는 값으로 남긴다
    const delims = vars.length === 1 || readRecord(text, pos, "\t,").hasTab ? "\t" : ",";
    const { cells, end } = readRecord(text, pos, delims);
    const raw = text.slice(pos, end);
    const startLine = line;
    line += raw.split("\n").length;
    pos = end + 1;
    if (raw.trim() === "") continue;

    if (isFirst) {
      isFirst = false;
      order = headerOrder(cells, vars);
      if (order) continue;
    }
    if (cells.length !== vars.length) mismatched.push(startLine);
    const columns = order ?? vars;
    rows.push(Object.fromEntries(vars.map((name) => [name, cells[columns.indexOf(name)] ?? ""])));
  }
  return { rows, mismatched, hasHeader: order !== null };
}

export interface NumberRange {
  prefix: string;
  start: number;
  end: number;
  /** 이 자릿수가 되도록 앞을 0으로 채운다 */
  digits: number;
}

export function numberRange({ prefix, start, end, digits }: NumberRange): string[] {
  if (![start, end].every((n) => Number.isSafeInteger(n) && n >= 0)) {
    throw new Error("시작과 끝은 0 이상의 정수로 넣어 주세요");
  }
  if (!Number.isInteger(digits) || digits < 1 || digits > 20) {
    throw new Error("자릿수는 1~20으로 넣어 주세요");
  }
  if (end < start) throw new Error("끝 번호가 시작 번호보다 작습니다");
  if (end - start + 1 > MAX_ROWS) throw new Error(`한 번에 ${MAX_ROWS}줄까지 만들 수 있습니다`);
  return Array.from(
    { length: end - start + 1 },
    (_, i) => prefix + String(start + i).padStart(digits, "0"),
  );
}

/** 번호를 한 변수에 채운다. 줄이 모자라면 마지막 줄의 다른 값들을 이어 쓴다 */
export function fillColumn(rows: VarRow[], name: string, values: string[]): VarRow[] {
  const last = rows[rows.length - 1] ?? {};
  return values.map((value, i) => ({ ...(rows[i] ?? last), [name]: value }));
}

/** 빈 값이 있는 줄 수 */
export const countIncomplete = (rows: VarRow[], vars: string[]) =>
  rows.filter((row) => vars.some((name) => !row[name]?.trim())).length;

/** 숫자만 있는 입력을 정수로. 범위를 벗어나거나 숫자가 아니면 null */
export function parseIntIn(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

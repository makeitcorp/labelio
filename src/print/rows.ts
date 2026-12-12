import type { VarRow } from "@/model/types";

/** 한 번에 만들 수 있는 라벨 종류 수. 장마다 그림을 만들어 한꺼번에 넘기므로 끝이 있어야 한다 */
export const MAX_ROWS = 500;

/** 쉼표로 나눈다. 따옴표로 감싼 칸의 쉼표는 값으로 본다 */
function splitCsv(line: string): string[] {
  const cells: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell.trim() === "") {
      cell = "";
      quoted = true;
    } else if (c === ",") {
      cells.push(cell);
      cell = "";
    } else cell += c;
  }
  cells.push(cell);
  return cells;
}

export interface PasteResult {
  rows: VarRow[];
  /** 칸 수가 변수 수와 다른 줄 번호 (1부터) */
  mismatched: number[];
}

/** 붙여넣은 글을 줄마다 한 장으로 읽는다. 변수가 하나면 쉼표도 값의 일부로 본다 */
export function parsePaste(text: string, vars: string[]): PasteResult {
  const rows: VarRow[] = [];
  const mismatched: number[] = [];
  text.split(/\r\n|\r|\n/).forEach((line, i) => {
    if (line.trim() === "") return;
    const cells = line.includes("\t")
      ? line.split("\t")
      : vars.length === 1
        ? [line]
        : splitCsv(line);
    if (cells.length !== vars.length) mismatched.push(i + 1);
    rows.push(Object.fromEntries(vars.map((name, c) => [name, (cells[c] ?? "").trim()])));
  });
  return { rows, mismatched };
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

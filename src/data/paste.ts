import { padRows, uniqueColumns } from "./table";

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

interface PasteRecord {
  cells: string[];
  /** 원문에서 이 행이 시작하는 줄 번호 (1부터) */
  line: number;
}

function readRecords(text: string, splitComma: boolean): PasteRecord[] {
  const records: PasteRecord[] = [];
  let line = 1;
  for (let pos = 0; pos < text.length; ) {
    // 따옴표 밖에 탭이 있으면 탭으로 나눈 행이다. 그 행의 쉼표는 값으로 남긴다
    const delims = !splitComma || readRecord(text, pos, "\t,").hasTab ? "\t" : ",";
    const { cells, end } = readRecord(text, pos, delims);
    const raw = text.slice(pos, end);
    if (raw.trim() !== "") records.push({ cells, line });
    line += raw.split("\n").length;
    pos = end + 1;
  }
  return records;
}

const coversVars = (cells: string[], vars: string[]) =>
  vars.length > 0 && vars.every((v) => cells.some((c) => c.trim() === v));

const isNumberLike = (cell: string) => /^[\d.,\-+\s]+$/.test(cell) && /\d/.test(cell);

/**
 * 변수 이름과 다른 머리글도 알아본다: 첫 행은 전부 글자인데,
 * 아래 행은 값이 있는 칸이 전부 숫자인 열이 하나라도 있으면 머리글이다.
 */
function looksLikeHeader(records: PasteRecord[]): boolean {
  if (records.length < 2) return false;
  const [first, ...body] = records;
  if (first.cells.some((c) => c.trim() === "" || isNumberLike(c))) return false;
  return first.cells.some((_, col) => {
    const cells = body.map((r) => r.cells[col]?.trim() ?? "").filter((c) => c !== "");
    return cells.length > 0 && cells.every(isNumberLike);
  });
}

export interface PasteResult {
  columns: string[];
  rows: string[][];
  /** 칸 수가 열 수와 다른 행이 시작하는 줄 번호 (1부터) */
  mismatched: number[];
  /** 첫 행을 머리글로 썼는지 */
  hasHeader: boolean;
}

/**
 * 붙여넣은 글을 표로 읽는다.
 * header를 안 주면 첫 행에 변수 이름이 모두 있거나, 글자뿐인 첫 행 아래에 숫자 열이 있으면 머리글로 본다.
 * 양식에 변수가 없으면 머리글로 본다.
 */
export function parsePaste(input: string, vars: string[], header?: boolean): PasteResult {
  const text = input.replace(/\r\n?/g, "\n");
  let records = readRecords(text, true);
  // 변수가 하나면 "1층, 창고"처럼 쉼표가 값일 때가 많다. 머리글로 열이 여럿임이 드러날 때만 나눈다
  if (vars.length === 1 && !coversVars(records[0]?.cells ?? [], vars)) {
    records = readRecords(text, false);
  }
  const first = records[0]?.cells ?? [];
  const hasHeader = records.length > 0 && (header ?? (vars.length === 0 || coversVars(first, vars) || looksLikeHeader(records)));
  const body = hasHeader ? records.slice(1) : records;

  const expected = hasHeader ? first.length : Math.max(vars.length, first.length);
  const width = body.reduce((max, r) => Math.max(max, r.cells.length), expected);
  const names = hasHeader ? first : vars;
  return {
    columns: uniqueColumns(Array.from({ length: width }, (_, i) => names[i] ?? "")),
    rows: padRows(
      body.map((r) => r.cells),
      width,
    ),
    mismatched: body.filter((r) => r.cells.length !== expected).map((r) => r.line),
    hasHeader,
  };
}

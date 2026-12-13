import { MAX_PRINT_ROWS, type DataTable } from "@/model/data";
import type { VarRow } from "@/model/types";

/** 표에 담는 행 수. 파일을 읽을 때(Rust)의 한도와 같다 */
export const MAX_TABLE_ROWS = 5000;

/** 열은 이름으로 찾으므로 비거나 겹치면 안 된다 */
export function uniqueColumns(names: string[]): string[] {
  const trimmed = names.map((n) => n.trim());
  const used = new Set<string>();
  return trimmed.map((name, i) => {
    const base = name || `열 ${i + 1}`;
    let out = base;
    // 만들어 낸 이름이 뒤에 나올 진짜 이름을 빼앗지 않게 한다
    const taken = (n: string) => used.has(n) || (n !== name && trimmed.includes(n));
    for (let n = 2; taken(out); n++) out = `${base} (${n})`;
    used.add(out);
    return out;
  });
}

export const padRows = (rows: string[][], width: number) =>
  rows.map((r) => Array.from({ length: width }, (_, i) => r[i] ?? ""));

/** 파일에서 읽은 표는 고치지 않는다. 다시 읽으면 고친 내용이 사라지기 때문이다 */
export const isEditable = (table: DataTable) => table.path === undefined;

/** 손으로 넣은 값이 있는지. 파일은 다시 열 수 있으므로 해당하지 않는다 */
export const hasHandInput = (table: DataTable | null) =>
  table !== null && isEditable(table) && table.rows.some((r) => r.some((c) => c.trim() !== ""));

export function manualTable(vars: string[], values: VarRow | null): DataTable {
  const columns = vars.length > 0 ? vars : ["열 1"];
  return {
    columns,
    rows: [columns.map((name) => values?.[name] ?? "")],
    sourceName: "직접 입력",
  };
}

export const setCell = (table: DataTable, row: number, col: number, value: string): DataTable => ({
  ...table,
  rows: table.rows.map((r, i) => (i === row ? r.map((c, j) => (j === col ? value : c)) : r)),
});

export const addRow = (table: DataTable): DataTable => ({
  ...table,
  rows: [...table.rows, table.columns.map(() => "")],
});

export const removeRow = (table: DataTable, row: number): DataTable => ({
  ...table,
  rows: table.rows.filter((_, i) => i !== row),
});

export const addColumn = (table: DataTable, name: string): DataTable =>
  table.columns.includes(name)
    ? table
    : { ...table, columns: [...table.columns, name], rows: table.rows.map((r) => [...r, ""]) };

/** 값들을 한 열에 채워 그 수만큼의 행으로 만든다. 행이 모자라면 마지막 행의 다른 값을 이어 쓴다 */
export function fillColumn(table: DataTable, column: string, values: string[]): DataTable {
  const col = table.columns.indexOf(column);
  // 한 행뿐이면 그 내용에 번호만 바꿔 늘린다. 여러 행이면 남의 행을 베끼지 않고 빈 행으로 늘린다
  const blank = table.columns.map(() => "");
  const last = table.rows.length === 1 ? table.rows[0] : blank;
  return {
    ...table,
    rows: values.map((value, i) =>
      (table.rows[i] ?? last).map((cell, j) => (j === col ? value : cell)),
    ),
  };
}

/** 검색어가 들어 있는 행 번호 */
export function searchRows(rows: string[][], query: string): number[] {
  const q = query.trim().toLowerCase();
  const out: number[] = [];
  rows.forEach((row, i) => {
    if (!q || row.some((c) => c.toLowerCase().includes(q))) out.push(i);
  });
  return out;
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
  if (end - start + 1 > MAX_PRINT_ROWS) {
    throw new Error(`한 번에 ${MAX_PRINT_ROWS}행까지 만들 수 있습니다`);
  }
  return Array.from(
    { length: end - start + 1 },
    (_, i) => prefix + String(start + i).padStart(digits, "0"),
  );
}

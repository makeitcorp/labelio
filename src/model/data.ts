import type { MergeSettings, VarRow } from "./types";

/** 한 번에 인쇄할 수 있는 행 수. 모든 장의 그림을 만든 뒤 한 번에 보내기 때문에 제한한다 */
export const MAX_PRINT_ROWS = 500;
export const MAX_COPIES = 999;

/** 읽어 온 표. 양식 파일에는 저장하지 않는다 */
export interface DataTable {
  columns: string[];
  /** 전부 문자열. 모든 행의 칸 수는 columns와 같다 */
  rows: string[][];
  /** 화면에 보여 줄 출처 (파일 이름, "붙여넣기" 등) */
  sourceName: string;
  /** 파일에서 읽었으면 다시 읽을 때 쓸 경로 */
  path?: string;
}

/** 인쇄 직전의 한 장. row를 applyVars에 그대로 넘긴다 */
export interface PrintRow {
  row: VarRow;
  copies: number;
  /** 표에서의 행 번호 (0부터) */
  sourceRow: number;
}

export interface RowProblem {
  sourceRow: number;
  message: string;
}

export interface BuiltRows {
  rows: PrintRow[];
  /** 인쇄를 막아야 하는 문제 */
  problems: RowProblem[];
}

/** 변수마다 연결할 열을 정한다. 저장된 연결이 표에 있으면 그것을, 없으면 이름이 같은 열을 쓴다 */
export function resolveColumns(
  vars: string[],
  columns: string[],
  merge: MergeSettings | undefined,
): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  for (const name of vars) {
    const saved = merge?.columnOf[name];
    if (saved && columns.includes(saved)) out[name] = saved;
    else out[name] = columns.find((c) => c.trim() === name.trim()) ?? null;
  }
  return out;
}

/** 장수 칸을 읽는다. 빈 칸은 1, 0은 건너뜀. 숫자가 아니거나 범위를 벗어나면 null */
export function parseCopies(cell: string): number | null {
  const t = cell.trim();
  if (t === "") return 1;
  if (!/^\d+$/.test(t)) return null;
  const n = Number(t);
  return n <= MAX_COPIES ? n : null;
}

/**
 * 표의 고른 행을 인쇄할 장 목록으로 바꾼다.
 * 미리보기, 인쇄 전 검사, 인쇄가 모두 이 함수 하나를 쓴다.
 */
export function buildRows(
  table: DataTable,
  rowIndexes: number[],
  vars: string[],
  merge: MergeSettings | undefined,
): BuiltRows {
  const columnOf = resolveColumns(vars, table.columns, merge);
  const indexOf = (column: string | null | undefined) =>
    column ? table.columns.indexOf(column) : -1;
  const varIndex = vars.map((name) => [name, indexOf(columnOf[name])] as const);
  const copiesIndex = indexOf(merge?.copiesColumn);

  const rows: PrintRow[] = [];
  const problems: RowProblem[] = [];
  for (const sourceRow of rowIndexes) {
    const cells = table.rows[sourceRow];
    if (!cells) continue;
    let copies = 1;
    if (copiesIndex >= 0) {
      const parsed = parseCopies(cells[copiesIndex] ?? "");
      if (parsed === null) {
        problems.push({
          sourceRow,
          message: `장수 "${cells[copiesIndex]}"을(를) 읽을 수 없습니다 (0~${MAX_COPIES}의 숫자)`,
        });
        continue;
      }
      copies = parsed;
    }
    if (copies === 0) continue;
    const row: VarRow = {};
    for (const [name, index] of varIndex) {
      if (index >= 0) row[name] = cells[index] ?? "";
    }
    rows.push({ row, copies, sourceRow });
  }
  return { rows, problems };
}

/** 인쇄될 총 장수 */
export function totalLabels(rows: PrintRow[]): number {
  return rows.reduce((sum, r) => sum + r.copies, 0);
}

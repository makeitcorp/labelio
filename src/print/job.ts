import {
  buildRows,
  resolveColumns,
  type DataTable,
  type PrintRow,
  type RowProblem,
} from "@/model/data";
import type { LabelDoc, VarRow } from "@/model/types";
import { applyVars, collectVars } from "@/model/vars";
import { checkedIndexes } from "@/store/data-store";

export interface PrintJob {
  doc: LabelDoc;
  /** 표에서 왔는지. 아니면 지금 문서 한 장 */
  fromTable: boolean;
  rows: PrintRow[];
  problems: RowProblem[];
  /** 장수를 열에서 읽었는지. 아니면 모든 장에 같은 장수를 쓴다 */
  usesCopiesColumn: boolean;
  /** 특정 행이 아니라 인쇄 전체에 대한 주의 */
  notices: string[];
  /** 값이 채워지는 변수. 빈 값 검사에 쓴다 */
  filledVars: string[];
  /** 값을 못 받아 `{{이름}}` 그대로 찍힐 변수 */
  rawVars: string[];
}

const quote = (names: string[]) => names.map((n) => `「${n}」`).join(", ");

export function makeJob(
  doc: LabelDoc,
  table: DataTable | null,
  checked: boolean[],
  previewVars: VarRow | null,
): PrintJob {
  const vars = collectVars(doc);
  const has = (name: string) => Object.prototype.hasOwnProperty.call(previewVars ?? {}, name);

  if (!table) {
    const missing = vars.filter((name) => !has(name));
    return {
      doc,
      fromTable: false,
      rows: [{ row: previewVars ?? {}, copies: 1, sourceRow: 0 }],
      problems: [],
      usesCopiesColumn: false,
      notices:
        missing.length > 0
          ? [`값이 없는 변수는 이름 그대로 인쇄됩니다: ${quote(missing)}`]
          : [],
      filledVars: vars.filter(has),
      rawVars: missing,
    };
  }

  const linked = resolveColumns(vars, table.columns, doc.merge);
  const unlinked = vars.filter((name) => linked[name] === null);
  const copiesColumn = doc.merge?.copiesColumn;
  const usesCopiesColumn = copiesColumn !== undefined && table.columns.includes(copiesColumn);
  const notices: string[] = [];
  if (unlinked.length > 0) {
    notices.push(`열에 연결되지 않은 변수는 이름 그대로 인쇄됩니다: ${quote(unlinked)}`);
  }
  if (copiesColumn !== undefined && !usesCopiesColumn) {
    notices.push(`장수 열 ${quote([copiesColumn])}이 표에 없어 아래 장수를 씁니다`);
  }
  return {
    doc,
    fromTable: true,
    ...buildRows(table, checkedIndexes(checked), vars, doc.merge),
    usesCopiesColumn,
    notices,
    filledVars: vars.filter((name) => linked[name] !== null),
    rawVars: unlinked,
  };
}

export interface Finding {
  message: string;
  /** true면 인쇄를 막는다 */
  blocking: boolean;
  /** 표의 행 번호 (0부터) */
  sourceRows: number[];
}

type CheckDoc = (doc: LabelDoc) => { blocking: boolean; message: string }[];

/** 오래 걸리는 일 중간에 화면이 그려지고 클릭이 처리되게 자리를 내준다 */
export const yieldToUi = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

const SLICE_MS = 12;

/** 행마다 값을 채워 검사하고 같은 문제끼리 묶는다. 막는 문제가 앞에 온다. 취소되면 null */
export async function checkJob(
  job: PrintJob,
  checkDoc: CheckDoc,
  onProgress: (done: number) => void,
  isCancelled: () => boolean,
): Promise<Finding[] | null> {
  const found = new Map<string, Finding>();
  const add = (message: string, blocking: boolean, sourceRow: number) => {
    const key = `${blocking}:${message}`;
    const finding = found.get(key) ?? { message, blocking, sourceRows: [] };
    // 같은 행의 두 요소에 같은 문제가 있어도 행 번호는 한 번만
    if (finding.sourceRows[finding.sourceRows.length - 1] !== sourceRow) {
      finding.sourceRows.push(sourceRow);
    }
    found.set(key, finding);
  };

  for (const p of job.problems) add(p.message, true, p.sourceRow);

  let sliceStart = performance.now();
  for (const [i, { row, sourceRow }] of job.rows.entries()) {
    if (performance.now() - sliceStart > SLICE_MS) {
      onProgress(i);
      await yieldToUi();
      sliceStart = performance.now();
    }
    if (isCancelled()) return null;
    for (const name of job.filledVars) {
      if (!row[name]?.trim()) add(`${quote([name])} 값이 비어 있습니다`, false, sourceRow);
    }
    const filled = applyVars(job.doc, row);
    if (filled.elements.some((el) => el.type === "qr" && !el.hidden && !el.content.trim())) {
      add("내용이 빈 QR은 인쇄되지 않습니다", false, sourceRow);
    }
    if (filled.elements.some((el) => el.type === "barcode" && !el.hidden && !el.value.trim())) {
      add("내용이 빈 바코드가 있습니다", false, sourceRow);
    }
    for (const issue of checkDoc(filled)) {
      add(issue.message, issue.blocking, sourceRow);
    }
  }
  return [...found.values()].sort((a, b) => Number(b.blocking) - Number(a.blocking));
}

/** 행 번호를 사람이 읽게. 많으면 줄인다 */
export function formatRows(sourceRows: number[], limit = 15): string {
  const shown = sourceRows.slice(0, limit).map((r) => r + 1);
  const rest = sourceRows.length - shown.length;
  return `${shown.join(", ")}행${rest > 0 ? ` 외 ${rest}개` : ""}`;
}

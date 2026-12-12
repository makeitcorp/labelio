import { buildRows, type DataTable } from "@/model/data";
import type { LabelDoc, VarRow } from "@/model/types";
import { collectVars } from "@/model/vars";

/** 한 행을 미리보기 값으로 바꾼다. 장수가 0이거나 잘못된 행도 내용은 볼 수 있어야 하므로 장수 열은 뺀다 */
export function previewRowOf(doc: LabelDoc, table: DataTable, index: number): VarRow | null {
  const merge = doc.merge && { columnOf: doc.merge.columnOf };
  const row = buildRows(table, [index], collectVars(doc), merge).rows[0]?.row;
  return row && Object.keys(row).length > 0 ? row : null;
}

export function sameRow(a: VarRow | null, b: VarRow | null): boolean {
  if (a === null || b === null) return a === b;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
}

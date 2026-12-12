import { create } from "zustand";
import type { TableRead, TableReadOptions } from "@/ipc/commands";
import type { DataTable } from "@/model/data";
import { platform } from "@/platform";
import { useDataStore } from "@/store/data-store";

interface SourceState {
  /** 지금 표가 파일에서 왔으면 읽은 결과의 설정과 안내. 행은 data-store에만 둔다 */
  file: Omit<TableRead, "rows"> | null;
  /** 사용자가 고른 읽기 설정. 없는 항목은 자동 */
  options: TableReadOptions;
  /** 표가 통째로 바뀔 때마다 오른다. 검색·쪽 같은 화면 상태를 비우는 데 쓴다 */
  version: number;
}

export const useSourceStore = create<SourceState>(() => ({ file: null, options: {}, version: 0 }));

let readGeneration = 0;

/** 표를 통째로 바꾼다. 진행 중이던 파일 읽기의 늦은 결과는 버려진다 */
export function replaceTable(
  table: DataTable | null,
  file: SourceState["file"] = null,
  options: TableReadOptions = {},
) {
  readGeneration++;
  useDataStore.getState().setTable(table);
  useSourceStore.setState((s) => ({ file, options, version: s.version + 1 }));
}

/** 파일을 읽어 표로 쓴다. 실패하면 던지고 지금 표와 설정은 그대로 둔다 */
export async function loadFile(path: string, options: TableReadOptions) {
  const mine = ++readGeneration;
  try {
    const { rows, ...file } = await platform.readTable(path, options);
    if (mine !== readGeneration) return;
    replaceTable({ columns: file.columns, rows, sourceName: file.fileName, path }, file, options);
  } catch (e) {
    if (mine === readGeneration) throw e;
  }
}

/** 칸·행·열을 고친다. 체크와 보고 있는 행은 지킨다 */
export function editTable(
  edit: (table: DataTable) => DataTable,
  checks: (checked: boolean[]) => boolean[] = (c) => c,
  row: (current: number | null) => number | null = (r) => r,
) {
  useDataStore.setState((s) =>
    s.table ? { table: edit(s.table), checked: checks(s.checked), currentRow: row(s.currentRow) } : s,
  );
}

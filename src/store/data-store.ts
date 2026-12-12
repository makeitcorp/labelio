import { create } from "zustand";
import type { DataTable } from "../model/data";

interface DataState {
  /** 불러온 표. 없으면 null */
  table: DataTable | null;
  /** 인쇄할 행인지. table.rows와 길이가 같다 */
  checked: boolean[];
  /** 캔버스와 미리보기에 보여 주는 행. 표가 없거나 고르지 않았으면 null */
  currentRow: number | null;

  setTable: (table: DataTable | null) => void;
  setChecked: (index: number, value: boolean) => void;
  setAllChecked: (value: boolean) => void;
  setCurrentRow: (index: number | null) => void;
}

export const useDataStore = create<DataState>((set) => ({
  table: null,
  checked: [],
  currentRow: null,

  setTable: (table) =>
    set({
      table,
      checked: table ? table.rows.map(() => true) : [],
      currentRow: table && table.rows.length > 0 ? 0 : null,
    }),

  setChecked: (index, value) =>
    set((s) => {
      if (index < 0 || index >= s.checked.length) return s;
      const checked = [...s.checked];
      checked[index] = value;
      return { checked };
    }),

  setAllChecked: (value) => set((s) => ({ checked: s.checked.map(() => value) })),

  setCurrentRow: (index) =>
    set((s) => ({
      currentRow:
        index === null || !s.table || index < 0 || index >= s.table.rows.length ? null : index,
    })),
}));

/** 체크된 행 번호 */
export function checkedIndexes(checked: boolean[]): number[] {
  const out: number[] = [];
  checked.forEach((v, i) => {
    if (v) out.push(i);
  });
  return out;
}

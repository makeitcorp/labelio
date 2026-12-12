import { create } from "zustand";
import type {
  LabelDoc,
  LabelElement,
  LabelSize,
  MergeSettings,
  MonoOptions,
  VarRow,
} from "../model/types";
import { newDoc, newId } from "../model/defaults";

const HISTORY_LIMIT = 100;

interface DocState {
  doc: LabelDoc;
  selectedIds: string[];
  /** 저장한 뒤 바뀌었는지 */
  dirty: boolean;
  /** 열려 있는 파일 경로 */
  filePath: string | null;
  /** 미리보기·캔버스에 채워 보여 줄 변수 값. null이면 `{{이름}}` 그대로 */
  previewVars: VarRow | null;
  past: LabelDoc[];
  future: LabelDoc[];

  /** 문서를 바꾼다. 실행 취소 기록에 남는다 */
  commit: (next: LabelDoc) => void;
  /** 드래그 중처럼 기록 없이 바꿀 때. 끝나면 commitTransient를 부른다 */
  setTransient: (next: LabelDoc) => void;
  /** setTransient로 바꾸기 전 문서를 기록에 넣는다 */
  commitTransient: (before: LabelDoc) => void;

  addElement: (el: LabelElement) => void;
  updateElement: (id: string, patch: Partial<LabelElement>) => void;
  updateElements: (ids: string[], fn: (el: LabelElement) => LabelElement) => void;
  removeElements: (ids: string[]) => void;
  duplicateElements: (ids: string[]) => void;
  /** 요소를 배열의 새 위치로 옮긴다 (뒤쪽이 위) */
  reorder: (id: string, toIndex: number) => void;
  setLabel: (label: LabelSize) => void;
  setMono: (mono: MonoOptions) => void;
  setName: (name: string) => void;
  setMerge: (merge: MergeSettings | undefined) => void;

  select: (ids: string[]) => void;
  setPreviewVars: (row: VarRow | null) => void;

  undo: () => void;
  redo: () => void;

  /** 새 문서나 불러온 문서로 바꾼다. 기록을 비운다 */
  load: (doc: LabelDoc, filePath: string | null) => void;
  markSaved: (filePath: string) => void;
}

export const useDocStore = create<DocState>((set, get) => ({
  doc: newDoc(),
  selectedIds: [],
  dirty: false,
  filePath: null,
  previewVars: null,
  past: [],
  future: [],

  commit: (next) =>
    set((s) => ({
      doc: next,
      past: [...s.past, s.doc].slice(-HISTORY_LIMIT),
      future: [],
      dirty: true,
    })),

  setTransient: (next) => set({ doc: next }),

  commitTransient: (before) =>
    set((s) =>
      before === s.doc
        ? s
        : { past: [...s.past, before].slice(-HISTORY_LIMIT), future: [], dirty: true },
    ),

  addElement: (el) => {
    const { doc, commit } = get();
    commit({ ...doc, elements: [...doc.elements, el] });
    set({ selectedIds: [el.id] });
  },

  updateElement: (id, patch) => {
    const { doc, commit } = get();
    commit({
      ...doc,
      elements: doc.elements.map((el) =>
        el.id === id ? ({ ...el, ...patch } as LabelElement) : el,
      ),
    });
  },

  updateElements: (ids, fn) => {
    const { doc, commit } = get();
    commit({
      ...doc,
      elements: doc.elements.map((el) => (ids.includes(el.id) ? fn(el) : el)),
    });
  },

  removeElements: (ids) => {
    const { doc, commit, selectedIds } = get();
    if (ids.length === 0) return;
    commit({ ...doc, elements: doc.elements.filter((el) => !ids.includes(el.id)) });
    set({ selectedIds: selectedIds.filter((id) => !ids.includes(id)) });
  },

  duplicateElements: (ids) => {
    const { doc, commit } = get();
    const copies = doc.elements
      .filter((el) => ids.includes(el.id))
      .map((el) => ({ ...el, id: newId(), x: el.x + 16, y: el.y + 16 }));
    if (copies.length === 0) return;
    commit({ ...doc, elements: [...doc.elements, ...copies] });
    set({ selectedIds: copies.map((c) => c.id) });
  },

  reorder: (id, toIndex) => {
    const { doc, commit } = get();
    const from = doc.elements.findIndex((el) => el.id === id);
    if (from < 0) return;
    const elements = [...doc.elements];
    const [moved] = elements.splice(from, 1);
    elements.splice(Math.max(0, Math.min(toIndex, elements.length)), 0, moved);
    commit({ ...doc, elements });
  },

  setLabel: (label) => {
    const { doc, commit } = get();
    commit({ ...doc, label });
  },

  setMono: (mono) => {
    const { doc, commit } = get();
    commit({ ...doc, mono });
  },

  setName: (name) => {
    const { doc, commit } = get();
    commit({ ...doc, name });
  },

  setMerge: (merge) => {
    const { doc, commit } = get();
    commit({ ...doc, merge });
  },

  select: (ids) => set({ selectedIds: ids }),
  setPreviewVars: (row) => set({ previewVars: row }),

  undo: () =>
    set((s) => {
      const prev = s.past[s.past.length - 1];
      if (!prev) return s;
      const ids = new Set(prev.elements.map((el) => el.id));
      return {
        doc: prev,
        past: s.past.slice(0, -1),
        future: [s.doc, ...s.future],
        selectedIds: s.selectedIds.filter((id) => ids.has(id)),
        dirty: true,
      };
    }),

  redo: () =>
    set((s) => {
      const next = s.future[0];
      if (!next) return s;
      const ids = new Set(next.elements.map((el) => el.id));
      return {
        doc: next,
        past: [...s.past, s.doc],
        future: s.future.slice(1),
        selectedIds: s.selectedIds.filter((id) => ids.has(id)),
        dirty: true,
      };
    }),

  load: (doc, filePath) =>
    set({
      doc,
      filePath,
      selectedIds: [],
      past: [],
      future: [],
      dirty: false,
      previewVars: null,
    }),

  markSaved: (filePath) => set({ filePath, dirty: false }),
}));

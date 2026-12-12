import { useEffect } from "react";
import { newId } from "@/model/defaults";
import type { LabelElement } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { shortcutOf } from "./shortcut-keys";

const PASTE_OFFSET = 16;
const TYPING_INPUT_EXCEPT = new Set(["range", "checkbox", "radio", "button", "submit", "file", "color"]);

/** 앱 안에서만 쓰는 복사 보관함. 시스템 클립보드는 건드리지 않는다 */
let clipboard: LabelElement[] = [];
let pasteCount = 0;

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLInputElement) return !TYPING_INPUT_EXCEPT.has(target.type);
  return target instanceof HTMLTextAreaElement || target.isContentEditable;
}

/** 대화상자나 메뉴가 떠 있으면 뒤에 있는 요소를 지우거나 옮기면 안 된다 */
function isOverlayOpen(): boolean {
  return (
    document.querySelector(
      '[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]',
    ) !== null
  );
}

const editable = (el: LabelElement) => !el.locked && !el.hidden;

function copySelection() {
  const { doc, selectedIds } = useDocStore.getState();
  const picked = doc.elements.filter((el) => selectedIds.includes(el.id));
  if (picked.length === 0) return false;
  clipboard = picked;
  pasteCount = 0;
  return true;
}

function removeSelection() {
  const { doc, selectedIds, removeElements } = useDocStore.getState();
  removeElements(
    doc.elements.filter((el) => selectedIds.includes(el.id) && !el.locked).map((el) => el.id),
  );
}

function paste() {
  if (clipboard.length === 0) return false;
  pasteCount += 1;
  const shift = PASTE_OFFSET * pasteCount;
  const copies = clipboard.map((el) => ({
    ...el,
    id: newId(),
    x: el.x + shift,
    y: el.y + shift,
    locked: false,
  }));
  const { doc, commit, select } = useDocStore.getState();
  commit({ ...doc, elements: [...doc.elements, ...copies] });
  select(copies.map((el) => el.id));
  return true;
}

/** 삭제·실행 취소·복제·복사 같은 전역 단축키. 화살표 이동은 캔버스가, 파일 단축키는 파일 쪽이 맡는다 */
export function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // 한글 조합 중의 Backspace·Esc는 글자를 고치는 키다
      if (e.isComposing || e.keyCode === 229) return;
      if (isTyping(e.target) || isOverlayOpen()) return;

      const s = useDocStore.getState();
      switch (shortcutOf(e)) {
        case "delete":
          if (s.selectedIds.length === 0) return;
          removeSelection();
          break;
        case "undo":
          s.undo();
          break;
        case "redo":
          s.redo();
          break;
        case "duplicate":
          s.duplicateElements(s.selectedIds);
          break;
        case "copy":
          if (!copySelection()) return;
          break;
        case "cut":
          if (!copySelection()) return;
          removeSelection();
          break;
        case "paste":
          if (!paste()) return;
          break;
        case "selectAll":
          s.select(s.doc.elements.filter(editable).map((el) => el.id));
          break;
        case "deselect":
          if (s.selectedIds.length === 0) return;
          s.select([]);
          break;
        default:
          return;
      }
      e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

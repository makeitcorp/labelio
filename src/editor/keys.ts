import { useEffect, useRef } from "react";
import type { LabelDoc, LabelElement } from "../model/types";
import { applyVars } from "../model/vars";
import { letterOf } from "../hooks/shortcut-keys";
import { useDocStore } from "../store/doc-store";
import { addRotation, rotateElement } from "./rotate";

const ARROWS: Record<string, [number, number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** 글자 입력칸이거나 화살표를 스스로 쓰는 위젯이면 건드리지 않는다 */
const OWN_KEYS = [
  "input",
  "textarea",
  "select",
  "[contenteditable=true]",
  ...[
    "slider",
    "tab",
    "menu",
    "menuitem",
    "listbox",
    "option",
    "combobox",
    "radio",
    "radiogroup",
    "toolbar",
    "dialog",
    "alertdialog",
  ].map((role) => `[role=${role}]`),
].join(",");

export const usesOwnKeys = (target: EventTarget | null) =>
  target instanceof Element && target.closest(OWN_KEYS) !== null;

const TYPING = "input, textarea, select, [contenteditable=true], [role=combobox]";
const OPEN_OVERLAY = "[role=dialog], [role=alertdialog], [role=menu], [role=listbox]";

/** 선택한 요소를 각자 제자리에서 돌린다. 돌릴 것이 없으면 false */
export function rotateSelected(delta: 90 | -90): boolean {
  const { doc, selectedIds, previewVars, commit } = useDocStore.getState();
  const turns = (el: LabelElement) => selectedIds.includes(el.id) && !el.locked && !el.hidden;
  if (!doc.elements.some(turns)) return false;
  // 화면에 보이는 크기를 기준으로 돌려야 변수 미리보기 중에도 가운데가 안 움직인다
  const shown = previewVars ? applyVars(doc, previewVars).elements : doc.elements;
  commit({
    ...doc,
    elements: doc.elements.map((el, i) =>
      turns(el) ? { ...el, ...rotateElement(shown[i], addRotation(el.rotation, delta)) } : el,
    ),
  });
  return true;
}

/** R은 시계 방향 90도, Shift+R은 반대 */
export function useRotateKey() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (letterOf(e) !== "r" || e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229) return;
      if (e.target instanceof Element && e.target.closest(TYPING)) return;
      if (document.querySelector(OPEN_OVERLAY)) return;
      if (rotateSelected(e.shiftKey ? -90 : 90)) e.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}

/** 화살표 1도트, Shift 8도트 이동. 누르고 있는 동안은 실행 취소 한 번으로 묶는다 */
export function useArrowMove() {
  const before = useRef<LabelDoc | null>(null);

  useEffect(() => {
    const flush = () => {
      if (!before.current) return;
      useDocStore.getState().commitTransient(before.current);
      before.current = null;
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const step = ARROWS[e.key];
      if (!step) {
        // 누른 채로 다른 단축키를 쓰면 그 기록보다 이동 기록이 먼저 남아야 한다
        if (e.key !== "Shift") flush();
        return;
      }
      if (e.defaultPrevented || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return;
      if (usesOwnKeys(e.target)) return;
      const { doc, selectedIds, setTransient } = useDocStore.getState();
      const movable = (id: string) => selectedIds.includes(id);
      if (!doc.elements.some((el) => movable(el.id) && !el.locked)) return;
      e.preventDefault();
      before.current ??= doc;
      const size = e.shiftKey ? 8 : 1;
      setTransient({
        ...doc,
        elements: doc.elements.map((el) =>
          movable(el.id) && !el.locked
            ? { ...el, x: el.x + step[0] * size, y: el.y + step[1] * size }
            : el,
        ),
      });
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (ARROWS[e.key]) flush();
    };
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("pointerdown", flush, true);
    window.addEventListener("blur", flush);
    return () => {
      flush();
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("pointerdown", flush, true);
      window.removeEventListener("blur", flush);
    };
  }, []);
}

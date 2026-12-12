import { ArrowDown, ArrowUp, Copy, type LucideIcon, RotateCw, Trash2 } from "lucide-react";
import { rotateSelected } from "@/editor";
import type { LabelDoc } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { stepOrder } from "./layer-order";

export interface SelectionAction {
  id: string;
  label: string;
  icon: LucideIcon;
  destructive?: boolean;
  run: () => void;
  isEnabled: (doc: LabelDoc, selectedIds: string[]) => boolean;
}

const hasUnlocked = (doc: LabelDoc, ids: string[]) =>
  doc.elements.some((el) => ids.includes(el.id) && !el.locked);

function step(direction: "forward" | "backward") {
  const { doc, selectedIds, commit } = useDocStore.getState();
  const elements = stepOrder(doc.elements, selectedIds, direction);
  if (elements !== doc.elements) commit({ ...doc, elements });
}

const canStep = (direction: "forward" | "backward") => (doc: LabelDoc, ids: string[]) =>
  stepOrder(doc.elements, ids, direction) !== doc.elements;

/** 길게 누르기 메뉴와 아래쪽 빠른 동작 줄이 함께 쓴다. 언제나 지금 선택한 요소에 한다 */
export const SELECTION_ACTIONS: SelectionAction[] = [
  {
    id: "duplicate",
    label: "복제",
    icon: Copy,
    run: () => {
      const { selectedIds, duplicateElements } = useDocStore.getState();
      duplicateElements(selectedIds);
    },
    isEnabled: (_doc, ids) => ids.length > 0,
  },
  {
    id: "rotate",
    label: "90도 회전",
    icon: RotateCw,
    run: () => void rotateSelected(90),
    isEnabled: (doc, ids) =>
      doc.elements.some((el) => ids.includes(el.id) && !el.locked && !el.hidden),
  },
  {
    id: "forward",
    label: "앞으로",
    icon: ArrowUp,
    run: () => step("forward"),
    isEnabled: canStep("forward"),
  },
  {
    id: "backward",
    label: "뒤로",
    icon: ArrowDown,
    run: () => step("backward"),
    isEnabled: canStep("backward"),
  },
  {
    id: "delete",
    label: "삭제",
    icon: Trash2,
    destructive: true,
    run: () => {
      const { doc, selectedIds, removeElements } = useDocStore.getState();
      removeElements(
        doc.elements.filter((el) => selectedIds.includes(el.id) && !el.locked).map((el) => el.id),
      );
    },
    isEnabled: hasUnlocked,
  },
];

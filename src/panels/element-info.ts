import { Barcode, Image, Minus, QrCode, Square, Type, type LucideIcon } from "lucide-react";
import type { ElementType, LabelElement } from "@/model/types";
import { useDocStore } from "@/store/doc-store";

export const ELEMENT_INFO: Record<ElementType, { label: string; icon: LucideIcon }> = {
  text: { label: "글자", icon: Type },
  qr: { label: "QR", icon: QrCode },
  barcode: { label: "바코드", icon: Barcode },
  line: { label: "선", icon: Minus },
  rect: { label: "사각형", icon: Square },
  image: { label: "그림", icon: Image },
};

export function elementTitle(el: LabelElement): string {
  if (el.name) return el.name;
  const content =
    el.type === "text"
      ? el.text
      : el.type === "qr"
        ? el.content
        : el.type === "barcode"
          ? el.value
          : "";
  const firstLine = content.trim().split("\n")[0];
  return firstLine || ELEMENT_INFO[el.type].label;
}

/** 입력칸이 닫히면서 늦게 확정될 때 이미 지워진 요소면 빈 기록만 남으므로 건너뛴다 */
export function patchElement(id: string, patch: Partial<LabelElement>) {
  const { doc, updateElement } = useDocStore.getState();
  if (doc.elements.some((el) => el.id === id)) updateElement(id, patch);
}

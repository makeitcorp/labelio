import * as React from "react";
import { toast } from "sonner";
import { elementBounds } from "@/editor";
import { useLayout } from "@/hooks/use-media-query";
import { errorMessage } from "@/lib/error-message";
import { newElement } from "@/model/defaults";
import type { ElementType, LabelElement } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { ELEMENT_INFO } from "./element-info";
import { IconButton } from "./icon-button";
import { loadImageFile } from "./load-image";

const TYPES: ElementType[] = ["text", "qr", "barcode", "line", "rect", "image"];
const STEP = 16;

/** 라벨 가운데에 놓는다. 이미 같은 자리에 있으면 조금씩 비켜서 겹쳐 안 보이는 일을 막는다 */
export function addCentered(el: LabelElement) {
  const { doc, addElement } = useDocStore.getState();
  const b = elementBounds(el);
  let x = Math.round(el.x - b.x + (doc.label.widthDots - b.width) / 2);
  let y = Math.round(el.y - b.y + (doc.label.heightDots - b.height) / 2);
  while (doc.elements.some((o) => o.x === x && o.y === y)) {
    x += STEP;
    y += STEP;
  }
  addElement({ ...el, x, y });
}

export function Toolbox() {
  const phone = useLayout() === "phone";
  const fileInput = React.useRef<HTMLInputElement>(null);

  const addImage = async (file: File) => {
    try {
      const { widthDots, heightDots } = useDocStore.getState().doc.label;
      const image = await loadImageFile(file, widthDots, heightDots);
      addCentered({ ...newElement("image", 0, 0), ...image } as LabelElement);
    } catch (e) {
      toast.error(errorMessage(e, "그림을 넣지 못했습니다"));
    }
  };

  return (
    <nav
      aria-label="요소 추가"
      className="flex shrink-0 items-center gap-1 bg-background max-md:min-w-0 max-md:flex-1 max-md:justify-around md:w-12 md:flex-col md:border-r md:py-2"
    >
      {TYPES.map((type) => (
        <IconButton
          key={type}
          icon={ELEMENT_INFO[type].icon}
          label={`${ELEMENT_INFO[type].label} 추가`}
          side={phone ? "top" : "right"}
          size="icon-lg"
          onClick={() =>
            type === "image" ? fileInput.current?.click() : addCentered(newElement(type, 0, 0))
          }
        />
      ))}
      <input
        ref={fileInput}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          // 같은 파일을 다시 골라도 change가 오게 비운다
          e.currentTarget.value = "";
          if (file) void addImage(file);
        }}
      />
    </nav>
  );
}

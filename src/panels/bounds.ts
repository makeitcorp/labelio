import { elementBounds } from "@/editor";
import type { LabelElement } from "@/model/types";
import { applyVarsForEdit } from "@/model/vars";
import { useDocStore } from "@/store/doc-store";
import type { Bounds } from "./arrange";

/** 변수 미리보기 중이면 캔버스에 보이는 글자(값을 채운 것)로 잰다 */
export function visibleBounds(el: LabelElement): Bounds {
  const { doc, previewVars } = useDocStore.getState();
  if (!previewVars) return elementBounds(el);
  return elementBounds(applyVarsForEdit({ ...doc, elements: [el] }, previewVars).elements[0]);
}

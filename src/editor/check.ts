import type { LabelDoc, LabelElement, LabelSize } from "../model/types";
import { imageStatus } from "./assets";
import { barcodeProblem } from "./barcode";
import { elementBounds, textOverflows } from "./geometry";
import { qrMatrix } from "./qr";

export interface DocIssue {
  elementId: string;
  kind:
    | "text-overflow"
    | "outside-label"
    | "near-edge"
    | "qr-too-long"
    | "barcode-invalid"
    | "barcode-thin"
    | "image-missing";
  /** true면 이대로 인쇄하면 안 된다 */
  blocking: boolean;
  message: string;
}

/** 그려지는 것이 없으면 라벨 밖에 있어도 문제가 아니다 */
function isBlank(el: LabelElement): boolean {
  if (el.type === "text") return el.text.trim() === "";
  if (el.type === "qr") return el.content === "";
  if (el.type === "barcode") return el.value.trim() === "";
  return el.type === "image" && !el.src;
}

function isOutside(el: LabelElement, label: LabelSize): boolean {
  const b = elementBounds(el);
  return (
    b.x < 0 || b.y < 0 || b.x + b.width > label.widthDots || b.y + b.height > label.heightDots
  );
}

/** 가장자리는 롤마다 조금씩 밀려 잘린다. 이 안쪽에 두면 안전하다 (B21S 실측 1mm 이하) */
export const SAFE_MARGIN_MM = 1;

export const safeMarginDots = (label: LabelSize) => Math.round((SAFE_MARGIN_MM * label.dpi) / 25.4);

function isNearEdge(el: LabelElement, label: LabelSize): boolean {
  const m = safeMarginDots(label);
  const b = elementBounds(el);
  return (
    b.x < m || b.y < m || b.x + b.width > label.widthDots - m || b.y + b.height > label.heightDots - m
  );
}

/** 인쇄 전 검사. 변수 값을 채운 문서를 넣는다. 숨긴 요소는 인쇄되지 않으므로 보지 않는다 */
export function checkDoc(doc: LabelDoc): DocIssue[] {
  const issues: DocIssue[] = [];
  for (const el of doc.elements) {
    if (el.hidden) continue;
    const add = (kind: DocIssue["kind"], blocking: boolean, message: string) =>
      issues.push({ elementId: el.id, kind, blocking, message });

    if (el.type === "text" && !isBlank(el) && textOverflows(el)) {
      add("text-overflow", true, "글자가 최소 크기로도 글상자에 들어가지 않습니다");
    }
    if (el.type === "qr" && el.content && !qrMatrix(el)) {
      add("qr-too-long", true, "QR 내용이 너무 깁니다");
      // 그릴 수 없는 QR은 크기도 어림값이라 위치를 따지지 않는다
      continue;
    }
    if (el.type === "barcode") {
      const problem = barcodeProblem(el);
      if (problem) {
        add("barcode-invalid", true, problem.message);
        continue;
      }
      if (!isBlank(el) && el.moduleWidth < 2) {
        add("barcode-thin", false, "바코드 막대 폭이 1도트면 인쇄한 뒤 읽히지 않을 수 있습니다");
      }
    }
    if (el.type === "image") {
      if (!el.src) add("image-missing", false, "그림이 비어 있습니다");
      // 못 읽는 그림은 renderDocToPng도 거절한다
      else if (imageStatus(el.src) === "error") add("image-missing", true, "그림을 읽을 수 없습니다");
    }
    if (!isBlank(el) && isOutside(el, doc.label)) {
      add("outside-label", false, "라벨 밖으로 나간 부분은 인쇄되지 않습니다");
    } else if (!isBlank(el) && isNearEdge(el, doc.label)) {
      // 알리기만 한다. 테두리처럼 일부러 끝까지 그리는 경우가 있어 인쇄는 막지 않는다
      add("near-edge", false, `가장자리 ${SAFE_MARGIN_MM}mm 안은 롤에 따라 잘릴 수 있습니다`);
    }
  }
  return issues;
}

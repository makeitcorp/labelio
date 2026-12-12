import type { LabelSize, TextElement, TextFit } from "@/model/types";
import { mmToDots } from "@/model/units";
import type { Bounds } from "./arrange";

/** 이보다 작은 한글은 라벨에서 읽기 어렵다 */
const READABLE_MM = 1.5;

/** 글자가 흐르는 방향으로 라벨 끝까지 남은 길이 */
export function roomFor(el: TextElement, label: LabelSize): number {
  return el.rotation === 90 || el.rotation === 270
    ? label.heightDots - Math.max(0, el.y)
    : label.widthDots - Math.max(0, el.x);
}

/**
 * 자동 줄임을 켤 때의 값. size는 회전하기 전 지금 글자 크기.
 * 폭이 없던 글자는 지금 폭을 쓰되 라벨 안으로 자른다. 밖으로 나간 폭을 그대로 잡으면 줄어들지 않는다.
 */
export function turnOnFit(
  el: TextElement,
  size: Pick<Bounds, "width" | "height">,
  label: LabelSize,
): { width: number; fit: TextFit } {
  const room = roomFor(el, label);
  const width = el.width ?? Math.max(1, room > 0 ? Math.min(size.width, room) : size.width);
  const readable = Math.max(mmToDots(READABLE_MM, label.dpi), Math.round(el.fontSize / 2));
  return {
    width,
    fit: {
      minFontSize: Math.max(1, Math.min(el.fontSize, readable)),
      // 이미 여러 줄이면 한 줄로 욱여넣지 않는다
      maxLines: Math.max(1, Math.round(size.height / (el.fontSize * el.lineHeight))),
    },
  };
}

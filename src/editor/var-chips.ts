// 편집 화면에서 값이 없는 `{{이름}}`을 이름표로 덮을 자리를 잰다. 인쇄에는 쓰지 않는다.
import Konva from "konva";
import type { TextElement } from "../model/types";
import { VAR_RE } from "../model/vars";
import { assetsVersion } from "./assets";
import { textConfig, type Box } from "./geometry";

export interface ChipSpan extends Box {
  name: string;
}

export interface LineLayout {
  /** Konva가 나눈 줄 */
  lines: { text: string; width: number }[];
  /** 글자 상자 폭 (여백 포함) */
  width: number;
  padding: number;
  align: TextElement["align"];
  lineHeightPx: number;
  letterSpacing: number;
}

const countVars = (text: string) => [...text.matchAll(VAR_RE)].length;

/**
 * 줄마다 `{{이름}}`이 차지하는 상자 (회전 전 글자 좌표).
 * Konva의 그리기(_sceneFunc)와 같은 방식으로 줄 시작을 정한다.
 * 변수가 줄바꿈에 걸쳐 쪼개졌거나 잘려 나갔으면 맞출 수 없어 null.
 */
export function chipSpans(text: string, layout: LineLayout, measure: (s: string) => number): ChipSpan[] | null {
  const { lines, width, padding, align, lineHeightPx, letterSpacing } = layout;
  const spans: ChipSpan[] = [];
  lines.forEach((line, i) => {
    const free = width - line.width - padding * 2;
    const start = padding + (align === "right" ? free : align === "center" ? free / 2 : 0);
    for (const m of line.text.matchAll(VAR_RE)) {
      const at = m.index ?? 0;
      const x = start + (at > 0 ? measure(line.text.slice(0, at)) : 0);
      // 마지막 글자 뒤 자간은 변수 자리가 아니다
      const w = measure(m[0]) - letterSpacing;
      spans.push({ name: m[1], x, y: padding + i * lineHeightPx, width: Math.max(1, w), height: lineHeightPx });
    }
  });
  return spans.length === countVars(text) ? spans : null;
}

const LIMIT = 2000;
const cache = new Map<string, ChipSpan[] | null>();
let cacheVersion = -1;

/** 글자 요소의 이름표 자리. 끌기 중에도 매 프레임 불리므로 결과를 기억한다 */
export function textChipSpans(el: TextElement): ChipSpan[] | null {
  if (countVars(el.text) === 0) return [];
  if (cacheVersion !== assetsVersion()) {
    cache.clear();
    cacheVersion = assetsVersion();
  }
  const config = textConfig(el);
  const key = JSON.stringify(config);
  if (cache.has(key)) return cache.get(key)!;
  const node = new Konva.Text(config);
  const spans = chipSpans(
    el.text,
    {
      lines: node.textArr,
      width: node.width(),
      padding: config.padding,
      align: el.align,
      lineHeightPx: config.lineHeight * config.fontSize,
      letterSpacing: config.letterSpacing,
    },
    (s) => node._getTextWidth(s),
  );
  node.destroy();
  if (cache.size >= LIMIT) cache.clear();
  cache.set(key, spans);
  return spans;
}

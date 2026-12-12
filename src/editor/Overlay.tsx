// 편집 화면에만 보이는 것들: 선택 상자, 손잡이, 안내선, 범위 선택. 화면 px로 그린다.
import { Fragment } from "react";
import { Line, Rect, Text } from "react-konva";
import type { LabelElement } from "../model/types";
import { imageStatus, useAssetsVersion } from "./assets";
import { elementBounds, linePolygon, unionBox, type Box } from "./geometry";
import { qrMatrix } from "./qr";
import { handlePoint, handlesFor } from "./resize";
import type { SnapLines } from "./snap";
import type { CanvasColors } from "./theme";
import { boxToScreen, toScreen, type View } from "./view";

const HANDLE_SIZE = 8;
/** 손잡이를 상자 밖으로 빼는 거리(px). 작은 요소도 가운데를 잡아 옮길 수 있다 */
export const HANDLE_OUTSET = 5;

interface OverlayProps {
  view: View;
  colors: CanvasColors;
}

export function SelectionOverlay({
  selected,
  showHandles,
  view,
  colors,
}: OverlayProps & { selected: LabelElement[]; showHandles: boolean }) {
  useAssetsVersion();
  const only = selected.length === 1 ? selected[0] : null;
  const union = selected.length > 1 ? unionBox(selected.map(elementBounds)) : null;
  return (
    <>
      {selected.map((el) => (
        <Outline key={el.id} el={el} view={view} colors={colors} />
      ))}
      {union && (
        <Rect
          {...inflate(boxToScreen(view, union), HANDLE_OUTSET)}
          stroke={colors.selection}
          strokeWidth={1}
          dash={[4, 3]}
        />
      )}
      {only &&
        showHandles &&
        !only.locked &&
        handlesFor(only).map((h) => {
          const p = toScreen(view, handlePoint(only, h, HANDLE_OUTSET / view.scale));
          return (
            <Rect
              key={h.id}
              x={p.x - HANDLE_SIZE / 2}
              y={p.y - HANDLE_SIZE / 2}
              width={HANDLE_SIZE}
              height={HANDLE_SIZE}
              cornerRadius={2}
              fill={colors.handle}
              stroke={colors.selection}
              strokeWidth={1.5}
            />
          );
        })}
    </>
  );
}

function Outline({ el, view, colors }: OverlayProps & { el: LabelElement }) {
  const style = {
    stroke: colors.selection,
    strokeWidth: 1,
    dash: el.locked ? [2, 3] : undefined,
  };
  if (el.type === "line") {
    const points = linePolygon(el).flatMap((p) => {
      const s = toScreen(view, p);
      return [s.x, s.y];
    });
    return <Line points={points} closed {...style} />;
  }
  return <Rect {...inflate(boxToScreen(view, elementBounds(el)), HANDLE_OUTSET)} {...style} />;
}

function inflate(b: Box, by: number): Box {
  return { x: b.x - by, y: b.y - by, width: b.width + by * 2, height: b.height + by * 2 };
}

export function GuideOverlay({
  guides,
  area,
  view,
  colors,
}: OverlayProps & { guides: SnapLines; area: { width: number; height: number } }) {
  return (
    <>
      {guides.x.map((x) => {
        const sx = toScreen(view, { x, y: 0 }).x;
        return (
          <Line key={`x${x}`} points={[sx, 0, sx, area.height]} stroke={colors.guide} strokeWidth={1} />
        );
      })}
      {guides.y.map((y) => {
        const sy = toScreen(view, { x: 0, y }).y;
        return (
          <Line key={`y${y}`} points={[0, sy, area.width, sy]} stroke={colors.guide} strokeWidth={1} />
        );
      })}
    </>
  );
}

export function MarqueeOverlay({ box, view, colors }: OverlayProps & { box: Box }) {
  const b = boxToScreen(view, box);
  return (
    <>
      <Rect {...b} fill={colors.selection} opacity={0.08} />
      <Rect {...b} stroke={colors.selection} strokeWidth={1} />
    </>
  );
}

function problemOf(el: LabelElement): string | null {
  if (el.type === "image") {
    if (!el.src) return "그림 없음";
    return imageStatus(el.src) === "error" ? "그림을 열 수 없음" : null;
  }
  if (el.type === "qr" && !qrMatrix(el)) return el.content ? "QR 내용이 너무 김" : "QR 내용 없음";
  return null;
}

/** 아무것도 안 그려지는 요소는 자리와 이유를 보여 준다 */
export function ProblemOverlay({ elements, view, colors }: OverlayProps & { elements: LabelElement[] }) {
  useAssetsVersion();
  return (
    <>
      {elements.map((el) => {
        const problem = problemOf(el);
        if (!problem) return null;
        const b = boxToScreen(view, elementBounds(el));
        return (
          <Fragment key={el.id}>
            <Rect {...b} stroke={colors.muted} strokeWidth={1} dash={[5, 4]} />
            <Text
              {...b}
              text={problem}
              fontSize={12}
              fill={colors.muted}
              align="center"
              verticalAlign="middle"
            />
          </Fragment>
        );
      })}
    </>
  );
}

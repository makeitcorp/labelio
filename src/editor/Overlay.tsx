// 편집 화면에만 보이는 것들: 선택 상자, 손잡이, 안내선, 범위 선택. 화면 px로 그린다.
import { Fragment } from "react";
import { Circle, Label, Line, Rect, Tag, Text } from "react-konva";
import type { LabelDoc, LabelElement } from "../model/types";
import { elementVars } from "../model/vars";
import { imageStatus, useAssetsVersion } from "./assets";
import { barcodeProblem } from "./barcode";
import { checkDoc } from "./check";
import { elementBounds, linePolygon, unionBox, type Box, type Point } from "./geometry";
import { qrMatrix } from "./qr";
import { handlePoint, handlesFor } from "./resize";
import type { SnapLines } from "./snap";
import type { CanvasColors } from "./theme";
import { boxToScreen, toScreen, type View } from "./view";

const HANDLE_SIZE = 8;
/** 손잡이를 상자 밖으로 빼는 거리(px). 작은 요소도 가운데를 잡아 옮길 수 있다 */
export const HANDLE_OUTSET = 5;

const ROTATE_DISTANCE = 22;
/** 손가락으로 쓸 때는 위쪽 크기 손잡이와 잡는 자리가 겹치지 않게 더 띄운다 */
const TOUCH_ROTATE_DISTANCE = 48;

/** 회전 손잡이 자리 (화면 px). 위쪽에 자리가 없으면 아래로, 아래도 없으면 상자 안으로 보낸다 */
export function rotateHandle(
  el: LabelElement,
  view: View,
  areaHeight: number,
  touch: boolean,
): { anchor: Point; knob: Point } {
  const distance = touch ? TOUCH_ROTATE_DISTANCE : ROTATE_DISTANCE;
  const b = boxToScreen(view, elementBounds(el));
  const x = b.x + b.width / 2;
  const top = b.y - HANDLE_OUTSET;
  if (top - distance >= HANDLE_SIZE) {
    return { anchor: { x, y: top }, knob: { x, y: top - distance } };
  }
  const bottom = b.y + b.height + HANDLE_OUTSET;
  if (bottom + distance <= areaHeight - HANDLE_SIZE) {
    return { anchor: { x, y: bottom }, knob: { x, y: bottom + distance } };
  }
  const inside = Math.max(top, 0);
  return { anchor: { x, y: inside }, knob: { x, y: inside + distance } };
}

interface OverlayProps {
  view: View;
  colors: CanvasColors;
}

export function SelectionOverlay({
  selected,
  showHandles,
  areaHeight,
  touch,
  view,
  colors,
}: OverlayProps & {
  selected: LabelElement[];
  showHandles: boolean;
  areaHeight: number;
  touch: boolean;
}) {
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
      {only && showHandles && !only.locked && (
        <RotateHandle {...rotateHandle(only, view, areaHeight, touch)} colors={colors} />
      )}
    </>
  );
}

function RotateHandle({
  anchor,
  knob,
  colors,
}: {
  anchor: Point;
  knob: Point;
  colors: CanvasColors;
}) {
  return (
    <>
      <Line
        points={[anchor.x, anchor.y, knob.x, knob.y]}
        stroke={colors.selection}
        strokeWidth={1}
      />
      <Circle
        {...knob}
        radius={HANDLE_SIZE / 2 + 1}
        fill={colors.handle}
        stroke={colors.selection}
        strokeWidth={1.5}
      />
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
          <Line key={`x${x}`} points={[sx, 0, sx, area.height]} stroke={colors.destructive} strokeWidth={1} />
        );
      })}
      {guides.y.map((y) => {
        const sy = toScreen(view, { x: 0, y }).y;
        return (
          <Line key={`y${y}`} points={[0, sy, area.width, sy]} stroke={colors.destructive} strokeWidth={1} />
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
  if (el.type === "barcode") {
    if (!el.value.trim()) return "바코드 값 없음";
    const problem = barcodeProblem(el);
    return problem && (problem.pending ? el.value : problem.message);
  }
  return null;
}

/** 값을 아직 안 채운 변수는 작성 중인 양식에서 정상이므로 빨갛게 표시하지 않는다 */
const isPending = (el: LabelElement) => el.type === "barcode" && barcodeProblem(el)?.pending;

const BOXED_ISSUES = ["outside-label", "text-overflow", "barcode-invalid"];

/** 인쇄에서 잘리거나 넘치는 요소를 상자로 알린다 */
export function IssueOverlay({
  doc,
  editingId,
  view,
  colors,
}: OverlayProps & { doc: LabelDoc; editingId: string | null }) {
  useAssetsVersion();
  const ids = new Set(
    checkDoc(doc)
      .filter((i) => BOXED_ISSUES.includes(i.kind))
      .map((i) => i.elementId),
  );
  return (
    <>
      {doc.elements
        .filter((el) => ids.has(el.id) && el.id !== editingId && !isPending(el))
        .map((el) => (
          <Rect
            key={el.id}
            {...boxToScreen(view, elementBounds(el))}
            stroke={colors.destructive}
            strokeWidth={1.5}
          />
        ))}
    </>
  );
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

const BADGE_HEIGHT = 18;

/**
 * 변수가 들어가는 자리를 옅게 칠하고 변수 이름표를 붙인다. 인쇄되지 않는다.
 * elements는 값을 채워 화면에 보이는 것, source는 `{{이름}}`이 남아 있는 원본이다.
 */
export function VariableOverlay({
  elements,
  source,
  view,
  colors,
  values,
}: OverlayProps & {
  elements: LabelElement[];
  source: LabelElement[];
  /** 지금 보고 있는 행의 값. 표가 없으면 null */
  values: Record<string, string> | null;
}) {
  useAssetsVersion();
  // 편집 화면은 빈 값 자리에 {{이름}}을 남기지만 인쇄에는 아무것도 안 찍힌다. 이름표로 알린다
  const tag = (name: string) =>
    values && Object.prototype.hasOwnProperty.call(values, name) && values[name].trim() === ""
      ? `${name} (빈 값)`
      : name;
  return (
    <>
      {elements.map((el) => {
        const original = source.find((s) => s.id === el.id);
        const names = original ? elementVars(original) : [];
        if (names.length === 0) return null;
        const b = boxToScreen(view, elementBounds(el));
        // 위에 자리가 없으면 상자 안쪽 위에 붙인다
        const y = b.y - BADGE_HEIGHT - 2 >= 0 ? b.y - BADGE_HEIGHT - 2 : b.y + 2;
        return (
          <Fragment key={el.id}>
            {/* QR과 바코드는 흰 칸이 물들면 모양을 읽기 어려워 테두리만 둔다 */}
            {el.type === "text" && <Rect {...b} fill={colors.selection} opacity={0.1} />}
            <Rect {...b} stroke={colors.selection} strokeWidth={1} dash={[3, 3]} opacity={0.6} />
            <Label x={b.x} y={y} opacity={0.9}>
              <Tag fill={colors.selection} cornerRadius={4} />
              <Text
                text={names.map(tag).join(" · ")}
                fontSize={11}
                height={BADGE_HEIGHT}
                verticalAlign="middle"
                padding={5}
                fill={colors.handle}
              />
            </Label>
          </Fragment>
        );
      })}
    </>
  );
}

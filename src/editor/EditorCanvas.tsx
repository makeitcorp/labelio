import { ArrowUp, Maximize, Minus, Plus } from "lucide-react";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent,
  type PointerEvent,
} from "react";
import { Group, Layer, Rect, Shape, Stage } from "react-konva";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { LabelDoc, LabelElement } from "../model/types";
import { applyVarsForEdit } from "../model/vars";
import { safeMarginDots } from "./check";
import { useDocStore } from "../store/doc-store";
import { ElementNode, PAPER } from "./ElementNode";
import {
  containsPoint,
  elementBounds,
  hitTest,
  intersects,
  unionBox,
  type Box,
  type Point,
  type Size,
} from "./geometry";
import { usesOwnKeys, useArrowMove, useRotateKey } from "./keys";
import {
  GuideOverlay,
  HANDLE_OUTSET,
  IssueOverlay,
  MarqueeOverlay,
  ProblemOverlay,
  rotateHandle,
  SelectionOverlay,
  VariableChips,
  VariableOverlay,
} from "./Overlay";
import { handlePoint, handlesFor, resizeElement, type Handle } from "./resize";
import { addRotation, rotateElement } from "./rotate";
import { activeGuides, snapLines, snapMove, type SnapLines } from "./snap";
import { TextEditor } from "./TextEditor";
import { useCanvasColors } from "./theme";
import { isDoubleTap, touchHandle, TOUCH_SIZE, type Tap } from "./touch";
import { clampView, fitView, pinchView, toLabel, toScreen, zoomAt, type View } from "./view";

// 화면 px 기준 거리
const SNAP_PX = 6;
const HIT_PX = 4;
const HANDLE_HIT_PX = 8;
const DRAG_START_PX = 3;
const TOUCH_HIT_PX = 16;
const PEN_HANDLE_HIT_PX = 12;
/** 이보다 적게 움직이면 끌기가 아니라 누르기로 본다 */
const SLOP_PX: Record<string, number> = { touch: 8, pen: 4 };
const LONG_PRESS_MS = 500;

/** 길게 누른 요소와 자리. 메뉴는 이 값을 받는 쪽이 띄운다 */
export interface LongPress {
  clientX: number;
  clientY: number;
  elementId: string;
}

/** 지금 session을 몰고 있는 포인터 */
interface Press {
  pointerId: number;
  type: string;
  at: Point;
  moved: boolean;
  /** 두 손가락이나 시스템이 가로채면 되돌릴 선택 */
  selected: string[];
  timer?: ReturnType<typeof setTimeout>;
}

/** 누르고 있는 동안의 작업 한 번 */
type Session =
  | { kind: "pan"; from: Point; view: View }
  | {
      kind: "pinch";
      ids: [number, number];
      from: [Point, Point];
      view: View;
      last: View;
    }
  | {
      kind: "move";
      from: Point;
      before: LabelDoc;
      ids: string[];
      box: Box;
      lines: SnapLines;
      started: boolean;
      /** 끌지 않고 놓으면 이것만 선택한다 (여러 개 선택한 상태에서 하나를 클릭) */
      clickId: string | null;
    }
  | {
      kind: "resize";
      from: Point;
      before: LabelDoc;
      /** 변수를 채운, 화면에 보이던 모습 */
      shown: LabelElement;
      handle: Handle;
      lines: SnapLines;
    }
  | {
      kind: "rotate";
      before: LabelDoc;
      shown: LabelElement;
      /** 상자 가운데 (화면 px) */
      center: Point;
      fromAngle: number;
    }
  | { kind: "marquee"; from: Point; keep: string[] };

const fillVars = (doc: LabelDoc) => {
  const { previewVars } = useDocStore.getState();
  return previewVars ? applyVarsForEdit(doc, previewVars) : doc;
};

const NO_GUIDES: SnapLines = { x: [], y: [] };

export function EditorCanvas({ onLongPress }: { onLongPress?: (press: LongPress) => void }) {
  const doc = useDocStore((s) => s.doc);
  const selectedIds = useDocStore((s) => s.selectedIds);
  const previewVars = useDocStore((s) => s.previewVars);
  const colors = useCanvasColors();

  const surface = useRef<HTMLDivElement>(null);
  const session = useRef<Session | null>(null);
  const press = useRef<Press | null>(null);
  /** 화면에 닿아 있는 손가락 */
  const fingers = useRef(new Map<number, Point>());
  const lastTap = useRef<Tap | null>(null);
  /** 사용자가 확대·이동하기 전까지는 창 크기를 따라 맞춘다 */
  const autoFit = useRef(true);
  const [area, setArea] = useState<Size>({ width: 0, height: 0 });
  const [view, setView] = useState<View>({ scale: 1, x: 0, y: 0 });
  const [guides, setGuides] = useState<SnapLines>(NO_GUIDES);
  const [marquee, setMarquee] = useState<Box | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [panMode, setPanMode] = useState(false);
  const [panning, setPanning] = useState(false);
  const [pointerType, setPointerType] = useState(() =>
    window.matchMedia("(pointer: coarse)").matches ? "touch" : "mouse",
  );
  const [lift, setLift] = useState(0);
  const touch = pointerType === "touch";
  const mouse = pointerType === "mouse";

  const shown = useMemo(
    () => (previewVars ? applyVarsForEdit(doc, previewVars) : doc),
    [doc, previewVars],
  );
  const visible = shown.elements.filter((el) => !el.hidden && el.id !== editingId);
  const selected = visible.filter((el) => selectedIds.includes(el.id));
  const editing = doc.elements.find((el) => el.id === editingId);

  const { widthDots, heightDots, printRotation = 0 } = doc.label;
  const safeMargin = safeMarginDots(doc.label);
  const ready = area.width > 0 && area.height > 0;

  useLayoutEffect(() => {
    const node = surface.current;
    if (!node) return;
    const observer = new ResizeObserver(() =>
      setArea({ width: node.clientWidth, height: node.clientHeight }),
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    autoFit.current = true;
  }, [widthDots, heightDots]);

  useLayoutEffect(() => {
    if (!ready) return;
    if (autoFit.current) setView(fitView(area, doc.label));
    else setView((v) => clampView(v, area, doc.label));
    // doc.label은 크기가 같아도 새 객체일 수 있어 값으로 본다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [area, ready, widthDots, heightDots]);

  /** 사용자가 화면을 옮기거나 확대할 때는 전부 여기를 거쳐 라벨이 화면 밖으로 나가지 않게 한다 */
  const moveView = useCallback((next: (v: View) => View) => {
    const node = surface.current;
    if (!node) return;
    autoFit.current = false;
    const size = { width: node.clientWidth, height: node.clientHeight };
    setView((v) => clampView(next(v), size, useDocStore.getState().doc.label));
  }, []);

  const zoomBy = (factor: number, at?: Point) => {
    moveView((v) => zoomAt(v, at ?? { x: area.width / 2, y: area.height / 2 }, factor));
  };

  const fit = () => {
    autoFit.current = true;
    setView(fitView(area, doc.label));
  };

  // React의 onWheel은 passive라 페이지 확대·뒤로 가기를 막지 못한다
  useEffect(() => {
    const node = surface.current;
    if (!node) return;
    const local = (e: { clientX: number; clientY: number }) => {
      const r = node.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      if (e.metaKey || e.ctrlKey) {
        // 마우스 휠 한 칸(약 100)이 너무 크게 뛰지 않게 자른다
        const delta = Math.max(-60, Math.min(60, e.deltaY * unit));
        const at = local(e);
        moveView((v) => zoomAt(v, at, Math.exp(-delta * 0.005)));
      } else {
        // Shift+휠은 macOS만 deltaX로 바꿔 준다
        const sideways = e.shiftKey && e.deltaX === 0;
        const dx = (sideways ? e.deltaY : e.deltaX) * unit;
        const dy = (sideways ? 0 : e.deltaY) * unit;
        moveView((v) => ({ ...v, x: v.x - dx, y: v.y - dy }));
      }
    };
    // macOS 웹뷰의 두 손가락 확대는 휠이 아니라 gesture 이벤트로 온다
    let lastScale = 1;
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      lastScale = 1;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      // 아이패드는 손가락 확대를 포인터 이벤트로도 보내서 두 번 커진다
      if (fingers.current.size > 0) return;
      const g = e as Event & { scale: number; clientX: number; clientY: number };
      const factor = g.scale / lastScale;
      lastScale = g.scale;
      const at = local(g);
      moveView((v) => zoomAt(v, at, factor));
    };
    // 손을 뗀 뒤 따라오는 가짜 마우스 이벤트가 방금 연 입력칸이나 메뉴의 포커스를 뺏는다
    const onTouchEnd = (e: TouchEvent) => {
      if (e.cancelable && !(e.target instanceof HTMLTextAreaElement)) e.preventDefault();
    };
    node.addEventListener("touchend", onTouchEnd, { passive: false });
    node.addEventListener("wheel", onWheel, { passive: false });
    node.addEventListener("gesturestart", onGestureStart);
    node.addEventListener("gesturechange", onGestureChange);
    return () => {
      node.removeEventListener("touchend", onTouchEnd);
      node.removeEventListener("wheel", onWheel);
      node.removeEventListener("gesturestart", onGestureStart);
      node.removeEventListener("gesturechange", onGestureChange);
    };
  }, [moveView]);

  useEffect(() => {
    const setSpace = (e: KeyboardEvent, down: boolean) => {
      if (e.code !== "Space") return;
      const hovering = surface.current?.matches(":hover") ?? false;
      if (down && (!hovering || usesOwnKeys(e.target))) return;
      // 도구 버튼에 포커스가 남아 있어도 스페이스가 그 버튼을 누르지 않게 한다
      if (hovering && !usesOwnKeys(e.target)) e.preventDefault();
      setPanMode(down);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      const s = session.current;
      if (s?.kind === "move" || s?.kind === "resize" || s?.kind === "rotate") {
        // 끄는 중에 삭제·실행 취소가 끼어들면 기록 순서가 꼬인다
        if (["Shift", "Alt", "Meta", "Control"].includes(e.key)) return;
        e.preventDefault();
        e.stopImmediatePropagation();
        if (e.key === "Escape") {
          useDocStore.getState().setTransient(s.before);
          session.current = null;
          setGuides(NO_GUIDES);
        }
        return;
      }
      setSpace(e, true);
    };
    const onKeyUp = (e: KeyboardEvent) => setSpace(e, false);
    const onBlur = () => setPanMode(false);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("blur", onBlur);
    };
  }, []);

  // 위의 키 처리보다 뒤에 등록해야 끄는 중의 화살표가 막힌다
  useArrowMove();
  useRotateKey();

  const pointOf = (e: { clientX: number; clientY: number }): Point => {
    const r = surface.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const handleAt = (el: LabelElement, at: Point, type: string): Handle | undefined => {
    if (type === "touch") return touchHandle(el, view, at, HANDLE_OUTSET);
    const reach = type === "pen" ? PEN_HANDLE_HIT_PX : HANDLE_HIT_PX;
    return handlesFor(el).find((h) => {
      const p = toScreen(view, handlePoint(el, h, HANDLE_OUTSET / view.scale));
      return Math.max(Math.abs(p.x - at.x), Math.abs(p.y - at.y)) <= reach;
    });
  };

  const hitAt = (elements: LabelElement[], at: Point, type: string): LabelElement | null => {
    const p = toLabel(view, at);
    return (
      hitTest(elements, p, HIT_PX / view.scale) ??
      (type === "touch" ? hitTest(elements, p, TOUCH_HIT_PX / view.scale) : null) ??
      null
    );
  };

  const clearSession = () => {
    clearTimeout(press.current?.timer);
    press.current = null;
    session.current = null;
    setGuides(NO_GUIDES);
    setMarquee(null);
    setPanning(false);
  };

  /** 누르기 전으로 되돌린다 */
  const cancelSession = () => {
    const s = session.current;
    const store = useDocStore.getState();
    if (s && "before" in s) store.setTransient(s.before);
    if (s && press.current) store.select(press.current.selected);
    clearSession();
  };

  const startPinch = () => {
    const [a, b] = [...fingers.current];
    session.current = {
      kind: "pinch",
      ids: [a[0], b[0]],
      from: [a[1], b[1]],
      view,
      last: view,
    };
  };

  const startPress = (e: PointerEvent, at: Point) => {
    const { clientX, clientY, pointerType: type } = e;
    const { selectedIds: before, doc: now } = useDocStore.getState();
    press.current = { pointerId: e.pointerId, type, at, moved: false, selected: before };
    if (type === "mouse" || !onLongPress) return;
    const { elements } = fillVars(now);
    const p = toLabel(view, at);
    const hit =
      hitAt(elements, at, type) ??
      // 끌 때와 같이, 선택한 상자는 빈 속을 눌러도 된다
      elements.find(
        (el) => before.includes(el.id) && !el.hidden && containsPoint(elementBounds(el), p),
      );
    if (!hit) return;
    press.current.timer = setTimeout(() => {
      cancelSession();
      lastTap.current = null;
      if (!before.includes(hit.id)) useDocStore.getState().select([hit.id]);
      onLongPress({ clientX, clientY, elementId: hit.id });
    }, LONG_PRESS_MS);
  };

  // 사라진 화면에서 길게 누르기가 불리지 않게 한다
  useEffect(() => () => clearTimeout(press.current?.timer), []);

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.target instanceof HTMLTextAreaElement) return;
    const type = e.pointerType || "mouse";
    const at = pointOf(e);
    if (type === "touch") {
      // 펜이나 마우스로 작업하는 동안 닿은 손바닥
      if (session.current && press.current && press.current.type !== "touch") return;
      if (e.isPrimary) {
        // 끝을 못 받은 손가락이 남아 있으면 한 손가락도 두 손가락으로 보인다
        if (session.current) cancelSession();
        fingers.current.clear();
      }
    } else if (type === "pen" && session.current && press.current?.type !== "pen") {
      cancelSession();
      fingers.current.clear();
    }
    if (type !== "touch" && session.current) return;
    setPointerType(type);
    // 패널 입력칸이 blur로 값을 확정한 뒤에 선택을 바꿔야 엉뚱한 요소에 적용되지 않는다
    surface.current?.focus({ preventScroll: true });
    // 입력이 끝나면 올려 둔 캔버스가 내려와 자리가 달라지므로, 이 누르기는 끝내기로만 쓴다
    if (editingId && type !== "mouse") return;
    const capture = () => {
      try {
        surface.current?.setPointerCapture(e.pointerId);
      } catch {
        // 이미 끝난 포인터면 잡을 것이 없다
      }
    };

    if (type === "touch") {
      fingers.current.set(e.pointerId, at);
      if (fingers.current.size > 1) {
        capture();
        if (fingers.current.size === 2) {
          cancelSession();
          startPinch();
        }
        return;
      }
    }

    if (e.button === 1 || (e.button === 0 && panMode)) {
      e.preventDefault();
      startPress(e, at);
      clearTimeout(press.current?.timer);
      session.current = { kind: "pan", from: at, view };
      setPanning(true);
      capture();
      return;
    }
    if (e.button !== 0) return;
    capture();
    startPress(e, at);

    const store = useDocStore.getState();
    const before = store.doc;
    const now = fillVars(before);
    const chosen = now.elements.filter((el) => store.selectedIds.includes(el.id) && !el.hidden);
    const only = chosen.length === 1 && !chosen[0].locked ? chosen[0] : null;

    if (only) {
      const { knob } = rotateHandle(only, view, area.height, touch);
      const reach = type === "touch" ? TOUCH_SIZE / 2 : HANDLE_HIT_PX + 2;
      if (Math.hypot(knob.x - at.x, knob.y - at.y) <= reach) {
        const b = elementBounds(only);
        const center = toScreen(view, { x: b.x + b.width / 2, y: b.y + b.height / 2 });
        session.current = {
          kind: "rotate",
          before,
          shown: only,
          center,
          fromAngle: angleOf(center, at),
        };
        return;
      }
    }

    const handle = only && handleAt(only, at, type);
    if (only && handle) {
      session.current = {
        kind: "resize",
        from: at,
        before,
        shown: only,
        handle,
        lines: snapLines(now.label, now.elements, [only.id]),
      };
      return;
    }

    const p = toLabel(view, at);
    const hit =
      hitAt(now.elements, at, type) ??
      // 테두리만 있는 상자도 선택한 뒤에는 속을 잡고 옮길 수 있다
      (only && containsPoint(elementBounds(only), p) ? only : null);

    if (!hit && type === "touch") {
      session.current = { kind: "pan", from: at, view };
      return;
    }
    if (!hit) {
      const keep = e.shiftKey ? store.selectedIds : [];
      if (!e.shiftKey) store.select([]);
      session.current = { kind: "marquee", from: p, keep };
      return;
    }

    const already = store.selectedIds.includes(hit.id);
    if (e.shiftKey && already) {
      store.select(store.selectedIds.filter((id) => id !== hit.id));
      return;
    }
    const nextIds = already
      ? store.selectedIds
      : e.shiftKey
        ? [...store.selectedIds, hit.id]
        : [hit.id];
    if (!already) store.select(nextIds);

    const moving = now.elements.filter((el) => nextIds.includes(el.id) && !el.locked && !el.hidden);
    const ids = moving.map((el) => el.id);
    session.current = {
      kind: "move",
      from: at,
      before,
      ids,
      box: unionBox(moving.map(elementBounds))!,
      lines: snapLines(now.label, now.elements, ids),
      started: false,
      clickId: already && !e.shiftKey && nextIds.length > 1 ? hit.id : null,
    };
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const at = pointOf(e);
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, at);
    const s = session.current;
    if (!s) return;

    if (s.kind === "pinch") {
      const [a, b] = s.ids.map((id) => fingers.current.get(id));
      if (!a || !b) return;
      const next = clampView(pinchView(s.view, s.from, [a, b]), area, doc.label);
      s.last = next;
      moveView(() => next);
      return;
    }

    const held = press.current;
    if (held?.pointerId !== e.pointerId) return;
    if (held.type !== "mouse" && !held.moved) {
      const moved = Math.hypot(at.x - held.at.x, at.y - held.at.y);
      if (moved < (SLOP_PX[held.type] ?? DRAG_START_PX)) return;
      held.moved = true;
      clearTimeout(held.timer);
      // 떨림으로 보고 넘긴 거리만큼 한 번에 튀지 않게 여기서부터 센다
      if (s.kind === "rotate") s.fromAngle = angleOf(s.center, at);
      else if (s.kind !== "marquee") s.from = at;
    }
    const store = useDocStore.getState();

    if (s.kind === "pan") {
      moveView(() => ({
        ...s.view,
        x: s.view.x + at.x - s.from.x,
        y: s.view.y + at.y - s.from.y,
      }));
      return;
    }

    if (s.kind === "marquee") {
      const p = toLabel(view, at);
      const box = {
        x: Math.min(p.x, s.from.x),
        y: Math.min(p.y, s.from.y),
        width: Math.abs(p.x - s.from.x),
        height: Math.abs(p.y - s.from.y),
      };
      setMarquee(box);
      const inside = fillVars(store.doc)
        .elements.filter((el) => !el.hidden && !el.locked && intersects(elementBounds(el), box))
        .map((el) => el.id);
      store.select([...new Set([...s.keep, ...inside])]);
      return;
    }

    if (s.kind === "rotate") {
      const turned = Math.round((angleOf(s.center, at) - s.fromAngle) / 90) * 90;
      const rotation = addRotation(s.shown.rotation, turned);
      store.setTransient(
        rotation === s.shown.rotation
          ? s.before
          : {
              ...s.before,
              elements: s.before.elements.map((el) =>
                el.id === s.shown.id ? { ...el, ...rotateElement(s.shown, rotation) } : el,
              ),
            },
      );
      return;
    }

    const tolerance = SNAP_PX / view.scale;
    const rawX = (at.x - s.from.x) / view.scale;
    const rawY = (at.y - s.from.y) / view.scale;

    if (s.kind === "move") {
      if (!s.started && Math.hypot(at.x - s.from.x, at.y - s.from.y) < DRAG_START_PX) return;
      s.started = true;
      let dx = Math.round(rawX);
      let dy = Math.round(rawY);
      if (e.altKey) {
        setGuides(NO_GUIDES);
      } else {
        const snap = snapMove({ ...s.box, x: s.box.x + dx, y: s.box.y + dy }, s.lines, tolerance);
        dx += snap.dx;
        dy += snap.dy;
        setGuides(activeGuides({ ...s.box, x: s.box.x + dx, y: s.box.y + dy }, s.lines));
      }
      store.setTransient(
        // 제자리로 돌아오면 원래 문서를 그대로 써서 빈 기록이 남지 않게 한다
        dx === 0 && dy === 0
          ? s.before
          : {
              ...s.before,
              elements: s.before.elements.map((el) =>
                s.ids.includes(el.id) ? { ...el, x: el.x + dx, y: el.y + dy } : el,
              ),
            },
      );
      return;
    }

    const patch = resizeElement(s.shown, s.handle, rawX, rawY, {
      shift: e.shiftKey,
      snap: e.altKey ? null : { lines: s.lines, tolerance },
    });
    const same = Object.entries(patch).every(
      ([key, value]) => (s.shown as unknown as Record<string, unknown>)[key] === value,
    );
    if (same) {
      store.setTransient(s.before);
      setGuides(NO_GUIDES);
      return;
    }
    // 채운 변수 값이 원문을 덮지 않도록 바뀐 값만 원래 요소에 얹는다
    store.setTransient({
      ...s.before,
      elements: s.before.elements.map((el) =>
        el.id === s.shown.id ? ({ ...el, ...patch } as LabelElement) : el,
      ),
    });
    const after = elementBounds({ ...s.shown, ...patch } as LabelElement);
    setGuides(e.altKey ? NO_GUIDES : resizeGuides(after, s.handle, s.shown, s.lines));
  };

  /** 손가락을 뗐을 때 두 손가락 작업을 정리한다. 처리했으면 true */
  const endFinger = (pointerId: number): boolean => {
    fingers.current.delete(pointerId);
    const s = session.current;
    if (s?.kind !== "pinch") return false;
    if (!s.ids.includes(pointerId)) return true;
    const rest = s.ids.find((id) => id !== pointerId)!;
    const from = fingers.current.get(rest);
    clearSession();
    if (from) {
      // 남은 손가락으로 이어서 옮긴다
      session.current = { kind: "pan", from, view: s.last };
      const { selectedIds: selected } = useDocStore.getState();
      press.current = { pointerId: rest, type: "touch", at: from, moved: true, selected };
    }
    return true;
  };

  const onPointerCancel = (e: PointerEvent) => {
    if (endFinger(e.pointerId)) return;
    if (press.current?.pointerId === e.pointerId) cancelSession();
  };

  const onPointerUp = (e: PointerEvent) => {
    if (endFinger(e.pointerId)) return;
    const s = session.current;
    const held = press.current;
    if (held?.pointerId !== e.pointerId) return;
    clearSession();
    if (!s) return;
    const store = useDocStore.getState();
    if (held.type !== "mouse" && !held.moved) {
      const tap = { at: held.at, time: e.timeStamp };
      if (isDoubleTap(lastTap.current, tap) && editAt(tap.at, held.type)) {
        lastTap.current = null;
        return;
      }
      lastTap.current = tap;
      // 넓힌 손잡이 자리나 빈 곳을 톡 누른 것이면 그 자리에 있는 것을 고른다
      if (s.kind === "resize" || s.kind === "rotate" || s.kind === "pan") {
        const now = fillVars(store.doc).elements;
        const inside =
          "shown" in s && containsPoint(elementBounds(s.shown), toLabel(view, tap.at));
        const hit = hitAt(now, tap.at, held.type) ?? (inside ? s.shown : null);
        store.select(hit ? [hit.id] : []);
        return;
      }
    }
    if (s.kind === "resize" || s.kind === "rotate" || (s.kind === "move" && s.started)) {
      store.commitTransient(s.before);
    } else if (s.kind === "move" && s.clickId && !held.moved) {
      store.select([s.clickId]);
    }
  };

  const editAt = (at: Point, type: string): boolean => {
    const hit = hitAt(fillVars(useDocStore.getState().doc).elements, at, type);
    if (hit?.type !== "text") return false;
    useDocStore.getState().select([hit.id]);
    setEditingId(hit.id);
    return true;
  };

  const onDoubleClick = (e: MouseEvent) => {
    // 터치·펜의 두 번 누르기는 onPointerUp에서 직접 센다
    if (e.target instanceof HTMLTextAreaElement || panMode || pointerType !== "mouse") return;
    editAt(pointOf(e), "mouse");
  };

  const finishEditing = (text: string) => {
    setEditingId(null);
    setLift(0);
    if (editing?.type !== "text" || text === editing.text) return;
    const { removeElements, updateElement } = useDocStore.getState();
    // 빈 글자는 화면에 안 보여서 남겨 두면 다시 고를 수 없다
    if (text.trim() === "") removeElements([editing.id]);
    else updateElement(editing.id, { text });
  };

  return (
    // 터치에서는 브라우저가 입력칸을 보여 주려고 안쪽을 스크롤하면 좌표가 어긋나 clip으로 막는다
    <div
      className={cn("relative h-full w-full bg-muted", mouse ? "overflow-hidden" : "overflow-clip")}
    >
      <div
        ref={surface}
        tabIndex={-1}
        className={cn(
          "absolute inset-0 touch-none outline-none select-none [-webkit-tap-highlight-color:transparent] [-webkit-touch-callout:none]",
          mouse ? "overflow-hidden" : "overflow-clip",
        )}
        style={{
          cursor: panning ? "grabbing" : panMode ? "grab" : "default",
          transform: lift ? `translateY(${-lift}px)` : undefined,
        }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
        onDoubleClick={onDoubleClick}
        onContextMenu={(e) => {
          // 길게 누르면 브라우저 메뉴가 뜬다. 마우스 오른쪽 단추는 그대로 둔다
          if (!mouse) e.preventDefault();
        }}
      >
        {ready && (
          <Stage width={area.width} height={area.height} listening={false}>
            <Layer listening={false}>
              <Group x={view.x} y={view.y} scaleX={view.scale} scaleY={view.scale}>
                <Rect width={widthDots} height={heightDots} fill={PAPER} />
                {visible.map((el) => (
                  <ElementNode key={el.id} element={el} />
                ))}
              </Group>
              <VariableChips elements={visible} view={view} colors={colors} />
              {/* 종이 밖으로 나간 부분은 인쇄되지 않으므로 흐리게 덮는다 */}
              <Shape
                fill={colors.surface}
                opacity={0.8}
                sceneFunc={(ctx, shape) => {
                  const w = widthDots * view.scale;
                  const h = heightDots * view.scale;
                  ctx.beginPath();
                  ctx.rect(0, 0, area.width, area.height);
                  // 반대 방향으로 감아 종이 자리를 뚫는다
                  ctx.moveTo(view.x, view.y);
                  ctx.lineTo(view.x, view.y + h);
                  ctx.lineTo(view.x + w, view.y + h);
                  ctx.lineTo(view.x + w, view.y);
                  ctx.closePath();
                  ctx.fillShape(shape);
                }}
              />
              <Rect
                x={view.x}
                y={view.y}
                width={widthDots * view.scale}
                height={heightDots * view.scale}
                stroke={colors.muted}
                strokeWidth={1}
                opacity={0.4}
              />
              {/* 안전 여백 안내선. 화면에만 보이고 인쇄되지 않는다 */}
              {widthDots > safeMargin * 2 && heightDots > safeMargin * 2 && (
                <Rect
                  x={view.x + safeMargin * view.scale}
                  y={view.y + safeMargin * view.scale}
                  width={(widthDots - safeMargin * 2) * view.scale}
                  height={(heightDots - safeMargin * 2) * view.scale}
                  stroke={colors.selection}
                  strokeWidth={1}
                  dash={[4, 4]}
                  opacity={0.5}
                />
              )}
              <VariableOverlay
                elements={visible}
                source={doc.elements}
                values={previewVars}
                view={view}
                colors={colors}
              />
              <ProblemOverlay elements={visible} view={view} colors={colors} />
              <IssueOverlay doc={shown} editingId={editingId} view={view} colors={colors} />
              <SelectionOverlay
                selected={selected}
                showHandles={!marquee}
                areaHeight={area.height}
                touch={touch}
                view={view}
                colors={colors}
              />
              <GuideOverlay guides={guides} area={area} view={view} colors={colors} />
              {marquee && <MarqueeOverlay box={marquee} view={view} colors={colors} />}
            </Layer>
          </Stage>
        )}
        {editing?.type === "text" && (
          <TextEditor
            key={editing.id}
            element={editing}
            view={view}
            onFinish={finishEditing}
            lift={lift}
            onLift={mouse ? undefined : setLift}
          />
        )}
      </div>
      {printRotation !== 0 && ready && (
        <div
          className="pointer-events-none absolute flex items-center gap-1 rounded-md border border-border bg-background px-1.5 py-0.5 text-xs text-muted-foreground"
          style={{ left: Math.max(view.x, 8), top: Math.max(view.y - 30, 8) }}
        >
          {/* 시계 방향으로 돌린 뒤 위가 되는 변을 가리킨다 */}
          <ArrowUp className="size-3.5" style={{ transform: `rotate(${-printRotation}deg)` }} />
          인쇄 방향 {printRotation}°
        </div>
      )}
      <div className="absolute right-3 bottom-3 flex touch-manipulation items-center gap-0.5 rounded-lg border border-border bg-background p-0.5 pointer-coarse:[&_button]:size-11">
        <Button variant="ghost" size="icon-sm" aria-label="축소" title="축소" onClick={() => zoomBy(1 / 1.25)}>
          <Minus />
        </Button>
        <span className="w-12 text-center text-xs text-muted-foreground tabular-nums">
          {Math.round(view.scale * 100)}%
        </span>
        <Button variant="ghost" size="icon-sm" aria-label="확대" title="확대" onClick={() => zoomBy(1.25)}>
          <Plus />
        </Button>
        <Button variant="ghost" size="icon-sm" aria-label="화면에 맞춤" title="화면에 맞춤" onClick={fit}>
          <Maximize />
        </Button>
      </div>
    </div>
  );
}

const angleOf = (center: Point, p: Point) =>
  (Math.atan2(p.y - center.y, p.x - center.x) * 180) / Math.PI;

/** 끌고 있는 변에 닿은 선만 보여 준다 */
function resizeGuides(box: Box, handle: Handle, el: LabelElement, lines: SnapLines): SnapLines {
  // 비율·칸 크기로 정해지는 크기조절은 선에 붙지 않는다
  if (el.type === "qr" || el.type === "line" || el.type === "barcode") return NO_GUIDES;
  if (el.type === "text" && handle.sx !== 0 && handle.sy !== 0) return NO_GUIDES;
  const x = handle.sx < 0 ? box.x : box.x + box.width;
  const y = handle.sy < 0 ? box.y : box.y + box.height;
  return {
    x: handle.sx === 0 ? [] : [...new Set(lines.x)].filter((v) => Math.abs(v - x) <= 0.5),
    y: handle.sy === 0 ? [] : [...new Set(lines.y)].filter((v) => Math.abs(v - y) <= 0.5),
  };
}

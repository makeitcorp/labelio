import { describe, expect, it } from "vitest";
import { newDoc, newElement } from "../model/defaults";
import type { LineElement, QrElement, RectElement, Rotation } from "../model/types";
import { elementBounds, groupOrigin, hitTest, linePolygon, localSize } from "./geometry";
import { darkRuns, qrMatrix } from "./qr";
import { handlesFor, resizeElement } from "./resize";
import { activeGuides, snapLines, snapMove } from "./snap";
import { clampView, fitView, toLabel, toScreen, zoomAt } from "./view";

const rect = (patch: Partial<RectElement> = {}) =>
  ({ ...newElement("rect", 10, 20), width: 100, height: 40, ...patch }) as RectElement;
const line = (patch: Partial<LineElement> = {}) =>
  ({ ...newElement("line", 10, 20), dx: 100, dy: 0, thickness: 3, ...patch }) as LineElement;
const qr = (patch: Partial<QrElement> = {}) =>
  ({ ...newElement("qr", 10, 20), ...patch }) as QrElement;
const handle = (el: Parameters<typeof handlesFor>[0], id: string) =>
  handlesFor(el).find((h) => h.id === id)!;
const free = { shift: false, snap: null };

describe("elementBounds", () => {
  it("회전해도 (x, y)가 보이는 상자의 왼쪽 위다", () => {
    expect(elementBounds(rect({ rotation: 90 }))).toEqual({ x: 10, y: 20, width: 40, height: 100 });
    expect(elementBounds(rect({ rotation: 180 }))).toEqual({ x: 10, y: 20, width: 100, height: 40 });
  });

  it("그룹 원점을 회전하면 정확히 그 상자를 덮는다", () => {
    for (const rotation of [0, 90, 180, 270] as Rotation[]) {
      const el = rect({ rotation });
      const { width: w, height: h } = localSize(el);
      const o = groupOrigin(el, { width: w, height: h });
      const rad = (rotation * Math.PI) / 180;
      const pts = [[0, 0], [w, 0], [w, h], [0, h]].map(([x, y]) => [
        Math.round(o.x + x * Math.cos(rad) - y * Math.sin(rad)),
        Math.round(o.y + x * Math.sin(rad) + y * Math.cos(rad)),
      ]);
      const b = elementBounds(el);
      expect(Math.min(...pts.map((p) => p[0]))).toBe(b.x);
      expect(Math.max(...pts.map((p) => p[0]))).toBe(b.x + b.width);
      expect(Math.min(...pts.map((p) => p[1]))).toBe(b.y);
      expect(Math.max(...pts.map((p) => p[1]))).toBe(b.y + b.height);
    }
  });

  it("가로·세로 선은 홀수 두께에서도 꼭짓점이 정수다", () => {
    for (const el of [line(), line({ dx: 0, dy: -30 }), line({ rotation: 90 })]) {
      for (const p of linePolygon(el)) {
        expect(Number.isInteger(p.x) && Number.isInteger(p.y)).toBe(true);
      }
    }
    expect(elementBounds(line())).toEqual({ x: 10, y: 20, width: 100, height: 3 });
    expect(elementBounds(line({ dx: -5 }))).toEqual({ x: 5, y: 20, width: 5, height: 3 });
  });
});

describe("hitTest", () => {
  it("테두리만 있는 상자의 속은 통과하고 위에 있는 것을 먼저 고른다", () => {
    const inner = rect({ id: "in", x: 40, y: 30, width: 20, height: 20, filled: true });
    const outer = rect({ id: "out" });
    const els = [inner, outer];
    expect(hitTest(els, { x: 50, y: 40 }, 2)?.id).toBe("in");
    expect(hitTest(els, { x: 11, y: 40 }, 2)?.id).toBe("out");
    expect(hitTest(els, { x: 90, y: 40 }, 2)).toBeNull();
  });

  it("숨김·잠금 요소는 고르지 않는다", () => {
    const p = { x: 50, y: 40 };
    expect(hitTest([rect({ filled: true, locked: true })], p, 2)).toBeNull();
    expect(hitTest([rect({ filled: true, hidden: true })], p, 2)).toBeNull();
  });

  it("비스듬한 선은 상자가 아니라 선 가까이에서만 잡힌다", () => {
    const el = line({ x: 0, y: 0, dx: 100, dy: 100 });
    expect(hitTest([el], { x: 50, y: 52 }, 3)).not.toBeNull();
    expect(hitTest([el], { x: 90, y: 10 }, 3)).toBeNull();
  });
});

describe("resizeElement", () => {
  it("왼쪽 위를 끌면 오른쪽 아래가 제자리다", () => {
    const el = rect();
    expect(resizeElement(el, handle(el, "nw"), 10, 5, free)).toEqual({
      x: 20,
      y: 25,
      width: 90,
      height: 35,
    });
  });

  it("90도 돌린 상자는 보이는 방향대로 늘어난다", () => {
    const el = rect({ rotation: 90 });
    expect(resizeElement(el, handle(el, "e"), 10, 0, free)).toMatchObject({ width: 100, height: 50 });
  });

  it("반대쪽을 지나쳐 끌어도 크기가 1 아래로 내려가지 않는다", () => {
    const el = rect();
    expect(resizeElement(el, handle(el, "e"), -500, 0, free)).toMatchObject({ x: 10, width: 1 });
  });

  it("끄는 변이 선에 붙는다", () => {
    const el = rect();
    const snap = { lines: { x: [115], y: [] }, tolerance: 6 };
    expect(resizeElement(el, handle(el, "e"), 2, 0, { shift: false, snap })).toMatchObject({
      width: 105,
    });
  });

  it("QR은 칸 크기가 정수로만 바뀌고 반대쪽 모서리가 제자리다", () => {
    const el = qr();
    const before = elementBounds(el);
    for (const d of [-30, -7, 3, 11, 40]) {
      const patch = resizeElement(el, handle(el, "nw"), d, d, free) as Partial<QrElement>;
      const after = elementBounds({ ...el, ...patch } as QrElement);
      expect(Number.isInteger(patch.moduleSize)).toBe(true);
      expect(after.x + after.width).toBe(before.x + before.width);
      expect(after.y + after.height).toBe(before.y + before.height);
    }
  });

  it("선은 끌지 않은 끝이 제자리고, 돌린 선도 보이는 대로 이어진다", () => {
    const el = line({ rotation: 90 });
    expect(resizeElement(el, handle(el, "end"), 7, 0, free)).toEqual({
      x: 10,
      y: 20,
      dx: 7,
      dy: 100,
      rotation: 0,
    });
    expect(resizeElement(line(), handle(el, "start"), 0, 30, { ...free, shift: true })).toMatchObject(
      { x: 10, y: 20, dx: 100, dy: 0 },
    );
  });
});

describe("스냅", () => {
  const label = { widthDots: 480, heightDots: 320, dpi: 203 };

  it("가장 가까운 선에 정수로 붙는다", () => {
    const lines = snapLines(label, [], []);
    const box = { x: 188, y: 3, width: 101, height: 20 };
    const d = snapMove(box, lines, 6);
    expect(d.dy).toBe(-3);
    expect(Number.isInteger(d.dx)).toBe(true);
    const moved = { ...box, x: box.x + d.dx, y: box.y + d.dy };
    expect(activeGuides(moved, lines)).toEqual({ x: [240], y: [0] });
  });

  it("멀면 그대로 두고, 옮기는 요소 자신과 숨긴 요소는 기준이 아니다", () => {
    const els = [rect({ id: "a" }), rect({ id: "b", hidden: true })];
    const lines = snapLines(label, els, ["a"]);
    expect(lines.x).toEqual([0, 240, 480]);
    expect(snapMove({ x: 100, y: 100, width: 20, height: 20 }, lines, 6)).toEqual({ dx: 0, dy: 0 });
  });
});

describe("QR", () => {
  it("묶은 사각형을 펼치면 원래 칸과 같다", () => {
    const matrix = qrMatrix({ content: "https://example.com/한글", ecc: "M" })!;
    const dark = new Set<string>();
    for (const r of darkRuns(matrix)) {
      for (let i = 0; i < r.length; i++) dark.add(`${r.row},${r.col + i}`);
    }
    for (let row = 0; row < matrix.size; row++) {
      for (let col = 0; col < matrix.size; col++) {
        expect(dark.has(`${row},${col}`)).toBe(matrix.isDark(row, col));
      }
    }
  });

  it("비었거나 너무 길면 null이다", () => {
    expect(qrMatrix({ content: "", ecc: "M" })).toBeNull();
    expect(qrMatrix({ content: "가".repeat(3000), ecc: "H" })).toBeNull();
  });
});

describe("화면 좌표", () => {
  it("맞춤은 라벨 전체가 들어오고, 확대해도 포인터 아래 자리가 그대로다", () => {
    const area = { width: 800, height: 600 };
    const { label } = newDoc();
    const view = fitView(area, label);
    const end = toScreen(view, { x: label.widthDots, y: label.heightDots });
    expect(view.x).toBeGreaterThan(0);
    expect(end.x).toBeLessThan(area.width);
    expect(end.y).toBeLessThan(area.height);
    const at = { x: 300, y: 200 };
    const before = toLabel(view, at);
    const after = toLabel(zoomAt(view, at, 1.7), at);
    expect(after.x).toBeCloseTo(before.x);
    expect(after.y).toBeCloseTo(before.y);
  });
});

describe("clampView", () => {
  const area = { width: 800, height: 600 };
  const label = { widthDots: 480, heightDots: 320, dpi: 203 };

  it("라벨이 영역보다 작으면 전체가 영역 안에 머문다", () => {
    expect(clampView({ scale: 1, x: -999, y: 999 }, area, label)).toEqual({ scale: 1, x: 8, y: 272 });
  });

  it("라벨이 영역보다 크면 가장자리가 여백까지만 들어온다", () => {
    expect(clampView({ scale: 4, x: 999, y: 999 }, area, label)).toEqual({ scale: 4, x: 96, y: 72 });
    const far = clampView({ scale: 4, x: -9999, y: -9999 }, area, label);
    expect(far.x + 480 * 4).toBe(800 - 96);
    expect(far.y + 320 * 4).toBe(600 - 72);
  });

  it("축마다 따로 제한한다", () => {
    const wide = { widthDots: 1000, heightDots: 100, dpi: 203 };
    expect(clampView({ scale: 1, x: 999, y: -999 }, area, wide)).toEqual({ scale: 1, x: 96, y: 8 });
  });

  it("범위 안이면 같은 객체를 돌려주고, 맞춤 결과는 건드리지 않는다", () => {
    const inside = { scale: 4, x: -300, y: -200 };
    expect(clampView(inside, area, label)).toBe(inside);
    const fitted = fitView(area, label);
    expect(clampView(fitted, area, label)).toBe(fitted);
  });

  it("영역과 크기가 같아지는 배율 앞뒤로 위치가 튀지 않는다", () => {
    const at = (scale: number) => clampView({ scale, x: 999, y: 0 }, area, label).x;
    const same = area.width / label.widthDots;
    expect(Math.abs(at(same * 1.001) - at(same * 0.999))).toBeLessThan(2);
  });

  it("영역이 줄어들면 다시 안으로 들어온다", () => {
    const v = { scale: 1, x: 312, y: 272 };
    expect(clampView(v, { width: 500, height: 340 }, label)).toEqual({ scale: 1, x: 12, y: 12 });
  });
});

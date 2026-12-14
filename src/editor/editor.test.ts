import { describe, expect, it } from "vitest";
import { newDoc, newElement } from "../model/defaults";
import type { BarcodeElement, BarcodeFormat, LineElement, QrElement, RectElement, Rotation } from "../model/types";
import { barcodeCode, barcodeProblem } from "./barcode";
import { checkDoc } from "./check";
import { fitFontSize } from "./fit";
import { elementBounds, groupOrigin, hitTest, linePolygon, localSize } from "./geometry";
import { darkRuns, qrMatrix } from "./qr";
import { handlesFor, resizeElement } from "./resize";
import { addRotation, printTransform, rotateElement } from "./rotate";
import { activeGuides, snapLines, snapMove } from "./snap";
import { isDoubleTap, liftToShow, touchHandle } from "./touch";
import { clampView, fitView, pinchView, toLabel, toScreen, zoomAt } from "./view";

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

describe("fitFontSize", () => {
  it("원래 크기에서 들어가면 한 번만 재고 그대로 쓴다", () => {
    let calls = 0;
    const fits = () => {
      calls += 1;
      return true;
    };
    expect(fitFontSize(40, 10, fits)).toEqual({ fontSize: 40, overflow: false });
    expect(calls).toBe(1);
  });

  it("들어가는 가장 큰 크기를 고른다", () => {
    for (let limit = 10; limit < 40; limit++) {
      expect(fitFontSize(40, 10, (s) => s <= limit)).toEqual({ fontSize: limit, overflow: false });
    }
  });

  it("최소 크기로도 안 들어가면 최소 크기와 넘침을 돌려준다", () => {
    expect(fitFontSize(40, 10, () => false)).toEqual({ fontSize: 10, overflow: true });
  });

  it("최소가 최대보다 크면 최대를 넘겨 키우지 않는다", () => {
    expect(fitFontSize(20, 50, () => false)).toEqual({ fontSize: 20, overflow: true });
  });
});

describe("checkDoc", () => {
  const check = (...elements: Parameters<typeof elementBounds>[0][]) =>
    checkDoc({ ...newDoc(), elements });

  it("안전 여백 안쪽은 통과하고, 가장자리에 닿으면 막지 않고 알리기만 한다", () => {
    // 203dpi에서 1mm는 8도트
    const inside = rect({ x: 8, y: 8, width: 464, height: 304 });
    expect(check(inside)).toEqual([]);
    expect(check({ ...inside, x: 7 })).toMatchObject([
      { elementId: inside.id, kind: "near-edge", blocking: false },
    ]);
  });

  it("라벨에 딱 맞는 요소는 가장자리 경고만, 1도트라도 나가면 라벨 밖 경고다", () => {
    const full = rect({ x: 0, y: 0, width: 480, height: 320 });
    expect(check(full)).toMatchObject([{ kind: "near-edge", blocking: false }]);
    expect(check({ ...full, width: 481 })).toMatchObject([
      { elementId: full.id, kind: "outside-label", blocking: false },
    ]);
    expect(check({ ...full, x: -1 })).toHaveLength(1);
  });

  it("너무 긴 QR은 막고, 빈 QR과 숨긴 요소는 보지 않는다", () => {
    const long = "가".repeat(3000);
    expect(check(qr({ content: long }))).toMatchObject([{ kind: "qr-too-long", blocking: true }]);
    expect(check(qr({ content: long, hidden: true }))).toEqual([]);
    expect(check(qr({ content: "", x: 9999 }))).toEqual([]);
  });

  it("빈 그림은 경고다", () => {
    expect(check(newElement("image", 0, 0))).toMatchObject([
      { kind: "image-missing", blocking: false },
    ]);
  });
});

describe("바코드", () => {
  const barcode = (patch: Partial<BarcodeElement> = {}) =>
    ({ ...newElement("barcode", 10, 20), ...patch }) as BarcodeElement;
  const code = (format: BarcodeFormat, value: string) => barcodeCode({ format, value });

  it("양옆 빈칸 없이 막대로 시작해 막대로 끝난다", () => {
    for (const [format, value] of [
      ["CODE128", "ABC-12345"],
      ["EAN13", "5901234123457"],
      ["EAN8", "96385074"],
      ["UPC", "123456789012"],
      ["CODE39", "ABC-1"],
      ["ITF", "1234"],
    ] as const) {
      const c = code(format, value)!;
      const last = c.bars[c.bars.length - 1];
      expect(c.bars[0].start).toBe(0);
      expect(last.start + last.length).toBe(c.modules);
    }
    expect(code("EAN13", "5901234123457")!.modules).toBe(95);
    expect(code("EAN8", "96385074")!.modules).toBe(67);
    expect(code("UPC", "123456789012")!.modules).toBe(95);
  });

  it("검사 숫자가 빠진 값은 붙여서 만들고, 틀린 값은 거절한다", () => {
    expect(code("EAN13", "590123412345")).toEqual(code("EAN13", "5901234123457"));
    expect(code("EAN13", "590123412345")!.text).toBe("5901234123457");
    expect(code("EAN8", "9638507")!.text).toBe("96385074");
    expect(code("UPC", "12345678901")!.text).toBe("123456789012");
    expect(code("EAN13", "5901234123450")).toBeNull();
  });

  it("형식에 없는 글자는 다른 값으로 바꾸지 않고 거절한다", () => {
    expect(code("CODE128", "가나")).toBeNull();
    expect(code("CODE128", "\u00c8")).toBeNull();
    expect(code("CODE39", "A*B")).toBeNull();
    expect(code("ITF", "123")).toBeNull();
  });

  it("폭은 칸 수 x 막대 폭, 높이는 막대와 글자의 합이다", () => {
    const el = barcode({ format: "EAN13", value: "5901234123457", moduleWidth: 3, height: 80 });
    expect(elementBounds({ ...el, showText: false })).toMatchObject({ width: 285, height: 80 });
    expect(elementBounds({ ...el, textSize: 20 })).toMatchObject({ width: 285, height: 104 });
    expect(elementBounds({ ...el, showText: false, rotation: 90 })).toMatchObject({
      width: 80,
      height: 285,
    });
  });

  it("가로로 끌면 막대 폭만 정수로, 세로로 끌면 높이만 바뀐다", () => {
    const el = barcode({ format: "EAN13", value: "5901234123457", moduleWidth: 2, height: 80 });
    expect(resizeElement(el, handle(el, "e"), 40, 0, free)).toMatchObject({
      moduleWidth: 2,
      height: 80,
    });
    expect(resizeElement(el, handle(el, "e"), 60, 0, free)).toMatchObject({
      moduleWidth: 3,
      height: 80,
    });
    expect(resizeElement(el, handle(el, "s"), 0, 25, free)).toMatchObject({
      moduleWidth: 2,
      height: 105,
    });
    const turned = { ...el, rotation: 90 as const };
    expect(resizeElement(turned, handle(turned, "s"), 0, 95, free)).toMatchObject({
      moduleWidth: 3,
      height: 80,
    });
    const patch = resizeElement(el, handle(el, "w"), -95, 0, free);
    expect(patch.x).toBe(el.x - 95);
  });

  it("안 맞는 값은 막고, 얇은 막대는 경고, 빈 값은 넘어간다", () => {
    const check = (el: BarcodeElement) => checkDoc({ ...newDoc(), elements: [el] });
    expect(check(barcode())).toEqual([]);
    expect(check(barcode({ format: "EAN13", value: "12" }))).toMatchObject([
      { kind: "barcode-invalid", blocking: true },
    ]);
    expect(check(barcode({ moduleWidth: 1 }))).toMatchObject([
      { kind: "barcode-thin", blocking: false },
    ]);
    expect(check(barcode({ value: " " }))).toEqual([]);
  });

  it("안 채운 변수와 잘못된 값을 구분한다", () => {
    expect(barcodeProblem({ format: "EAN13", value: "{{코드}}" })?.pending).toBe(true);
    expect(barcodeProblem({ format: "EAN13", value: "12" })?.pending).toBe(false);
  });
});

describe("회전", () => {
  const center = (b: ReturnType<typeof elementBounds>) => [b.x + b.width / 2, b.y + b.height / 2];

  it("상자 가운데가 반 도트 안에서 제자리다", () => {
    for (const el of [rect(), rect({ width: 101 }), line(), line({ dx: 30, dy: -51 })]) {
      for (const rotation of [90, 180, 270] as Rotation[]) {
        const after = { ...el, ...rotateElement(el, rotation) } as typeof el;
        const [bx, by] = center(elementBounds(el));
        const [ax, ay] = center(elementBounds(after));
        expect(Math.abs(ax - bx)).toBeLessThanOrEqual(0.5);
        expect(Math.abs(ay - by)).toBeLessThanOrEqual(0.5);
        expect(Number.isInteger(after.x) && Number.isInteger(after.y)).toBe(true);
      }
    }
  });

  it("폭과 높이 차가 홀수여도 네 번 돌리면 처음 자리다", () => {
    for (const step of [90, -90]) {
      let el = rect({ width: 101, height: 40 });
      const start = el;
      for (let i = 0; i < 4; i++) {
        el = { ...el, ...rotateElement(el, addRotation(el.rotation, step)) };
      }
      expect(el).toEqual(start);
    }
  });

  it("인쇄 방향 변환은 네 모서리를 시계 방향으로 옮긴다", () => {
    const size = { width: 480, height: 320 };
    const move = (rotation: Rotation, x: number, y: number) => {
      const [a, b, c, d, e, f] = printTransform(rotation, size).matrix;
      return [a * x + c * y + e, b * x + d * y + f];
    };
    expect(printTransform(90, size)).toMatchObject({ width: 320, height: 480 });
    expect(printTransform(180, size)).toMatchObject({ width: 480, height: 320 });
    // 원래 왼쪽 위 모서리가 90도면 오른쪽 위, 180도면 오른쪽 아래, 270도면 왼쪽 아래
    expect(move(90, 0, 0)).toEqual([320, 0]);
    expect(move(180, 0, 0)).toEqual([480, 320]);
    expect(move(270, 0, 0)).toEqual([0, 480]);
    expect(move(90, 480, 320)).toEqual([0, 480]);
    expect(move(270, 480, 320)).toEqual([320, 0]);
  });
});

describe("터치", () => {
  const view = { scale: 2, x: 30, y: 10 };
  const at = (el: Parameters<typeof touchHandle>[0], x: number, y: number) =>
    touchHandle(el, { scale: 1, x: 0, y: 0 }, { x, y }, 5)?.id;

  it("두 손가락 사이에 있던 자리가 움직인 뒤에도 그 사이에 있다", () => {
    const next = pinchView(
      view,
      [{ x: 100, y: 100 }, { x: 200, y: 100 }],
      [{ x: 80, y: 160 }, { x: 280, y: 160 }],
    );
    expect(next.scale).toBe(4);
    expect(toLabel(next, { x: 180, y: 160 })).toEqual(toLabel(view, { x: 150, y: 100 }));
  });

  it("손가락 간격이 그대로면 배율은 안 바뀌고, 두 손가락이 겹쳐도 값이 깨지지 않는다", () => {
    const a = { x: 100, y: 100 };
    const b = { x: 200, y: 100 };
    const move = (p: typeof a) => ({ x: p.x + 7, y: p.y - 3 });
    expect(pinchView(view, [a, b], [move(a), move(b)])).toEqual({ scale: 2, x: 37, y: 7 });
    expect(Number.isFinite(pinchView(view, [a, a], [b, b]).x)).toBe(true);
  });

  it("큰 상자의 모서리는 44px 안에서 잡히고 가운데는 옮기기로 남는다", () => {
    const el = rect({ x: 100, y: 100, width: 200, height: 200 });
    expect(at(el, 83, 83)).toBe("nw");
    expect(at(el, 73, 73)).toBe("nw");
    expect(at(el, 117, 117)).toBe("nw");
    expect(at(el, 72, 100)).toBeUndefined();
    expect(at(el, 200, 320)).toBe("s");
    expect(at(el, 200, 200)).toBeUndefined();
  });

  it("작은 상자는 속이 전부 옮기기고, 손잡이 자리는 바깥으로 44px이다", () => {
    const el = rect({ x: 100, y: 100, width: 20, height: 20 });
    for (const [x, y] of [[101, 101], [110, 110], [119, 119]]) expect(at(el, x, y)).toBeUndefined();
    expect(at(el, 164, 164)).toBe("se");
    expect(at(el, 165, 165)).toBeUndefined();
  });

  it("짧은 선도 가운데를 잡아 옮길 수 있고 끝은 바깥에서 잡힌다", () => {
    const el = line({ x: 100, y: 100, dx: 30, dy: 0 });
    expect(at(el, 115, 101)).toBeUndefined();
    expect(at(el, 80, 101)).toBe("start");
    expect(at(el, 150, 101)).toBe("end");
    expect(at(el, 150, 130)).toBeUndefined();
  });

  it("입력칸이 키보드에 가려진 만큼만 올린다", () => {
    const visible = { top: 0, bottom: 400 };
    expect(liftToShow({ top: 100, bottom: 150 }, visible)).toBe(0);
    expect(liftToShow({ top: 500, bottom: 540 }, visible)).toBe(152);
    // 보이는 자리보다 크면 이어 쓰는 끝을 보여 준다
    expect(liftToShow({ top: 0, bottom: 900 }, visible)).toBe(512);
    expect(liftToShow({ top: -50, bottom: 0 }, visible)).toBe(-62);
  });

  it("빠르고 가까운 두 번만 두 번 누르기다", () => {
    const first = { at: { x: 10, y: 10 }, time: 1000 };
    expect(isDoubleTap(null, first)).toBe(false);
    expect(isDoubleTap(first, { at: { x: 20, y: 15 }, time: 1250 })).toBe(true);
    expect(isDoubleTap(first, { at: { x: 60, y: 10 }, time: 1250 })).toBe(false);
    expect(isDoubleTap(first, { at: { x: 10, y: 10 }, time: 1500 })).toBe(false);
  });
});

describe("applyVarsForEdit", () => {
  it("값이 빈 변수는 자리를 남기고, 값이 있으면 채운다", async () => {
    const { applyVarsForEdit, elementVars } = await import("../model/vars");
    const doc = { ...newDoc(), elements: [{ ...newElement("text", 10, 20), text: "{{이름}} {{번호}}" }] };
    const [el] = applyVarsForEdit(doc, { 이름: "홍길동", 번호: " " }).elements;
    expect(el).toMatchObject({ text: "홍길동 {{번호}}" });
    expect(elementVars(doc.elements[0])).toEqual(["이름", "번호"]);
  });
});

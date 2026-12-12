import { describe, expect, it } from "vitest";
import { newDoc, newElement } from "@/model/defaults";
import type { LabelElement, RectElement } from "@/model/types";
import { alignElements, distributeElements, type BoundsOf } from "./arrange";
import { changeDpi, resizeLabel } from "./label-size";
import { dropIndex } from "./layer-order";
import { fitInside } from "./load-image";
import { parseNumber } from "./number";

const label = { widthDots: 480, heightDots: 320, dpi: 203 };
const rect = (id: string, x: number, y: number, width: number, height: number, locked = false) =>
  ({ ...newElement("rect", x, y), id, width, height, locked }) as RectElement;
const boundsOf: BoundsOf = (el) => {
  const r = el as RectElement;
  return { x: r.x, y: r.y, width: r.width, height: r.height };
};
const xs = (els: LabelElement[]) => els.map((el) => el.x);

describe("정렬", () => {
  it("하나면 라벨 가운데에 맞춘다", () => {
    const [el] = alignElements([rect("a", 0, 0, 80, 20)], ["a"], "centerX", label, boundsOf);
    expect([el.x, el.y]).toEqual([200, 0]);
  });

  it("여러 개면 선택한 것의 바깥 상자에 맞추고 나머지는 두며 정수로 만든다", () => {
    const els = [rect("a", 10, 0, 20, 10), rect("b", 50, 0, 41, 10), rect("c", 300, 0, 10, 10)];
    expect(xs(alignElements(els, ["a", "b"], "right", label, boundsOf))).toEqual([71, 50, 300]);
    const centered = xs(alignElements(els, ["a", "b"], "centerX", label, boundsOf));
    expect(centered.every(Number.isInteger)).toBe(true);
  });

  it("잠긴 요소는 옮기지 않는다", () => {
    const els = [rect("a", 10, 0, 20, 10), rect("b", 50, 0, 20, 10, true)];
    expect(xs(alignElements(els, ["a", "b"], "left", label, boundsOf))).toEqual([10, 50]);
  });

  it("(x, y)가 바깥 상자와 다른 요소(선)는 이동량만 더한다", () => {
    const line = { ...newElement("line", 100, 50), id: "l", dx: -40, dy: 0 } as LabelElement;
    const bounds: BoundsOf = (el) => ({ x: el.x - 40, y: el.y, width: 40, height: 3 });
    expect(alignElements([line], ["l"], "left", label, bounds)[0].x).toBe(40);
  });
});

describe("간격 맞춤", () => {
  it("양 끝은 두고 사이 간격을 같게 한다. 배열 순서는 그대로", () => {
    const els = [rect("c", 100, 0, 10, 10), rect("a", 0, 0, 10, 10), rect("b", 20, 0, 30, 10)];
    expect(xs(distributeElements(els, ["a", "b", "c"], "x", boundsOf))).toEqual([100, 0, 40]);
  });

  it("셋 미만이면 바꾸지 않는다", () => {
    const els = [rect("a", 0, 0, 10, 10), rect("b", 20, 0, 30, 10)];
    expect(distributeElements(els, ["a", "b"], "x", boundsOf)).toBe(els);
  });
});

describe("레이어 순서", () => {
  // 배열 [a, b, c] = 화면 위에서부터 c, b, a
  it.each([
    [0, 0, 2], // a를 맨 위로
    [0, 1, 1], // a를 c와 b 사이로
    [2, 3, 0], // c를 맨 아래로
    [1, 1, 1], // b의 바로 위 틈 = 제자리
    [1, 2, 1], // b의 바로 아래 틈 = 제자리
  ])("from %i, 틈 %i -> %i", (from, gap, to) => {
    expect(dropIndex(3, from, gap)).toBe(to);
  });
});

describe("라벨 크기", () => {
  it("mm를 도트로 바꾸고 범위를 벗어나면 자른다", () => {
    expect(resizeLabel(newDoc(), 50, 30).label).toEqual({ widthDots: 400, heightDots: 240, dpi: 203 });
    expect(resizeLabel(newDoc(), 0, 30).label.widthDots).toBe(40);
  });

  it("해상도를 바꾸면 실제 크기가 그대로다", () => {
    const doc = { ...newDoc(), elements: [rect("a", 80, 40, 160, 80)] };
    const next = changeDpi(doc, 300);
    expect(next.label).toEqual({ widthDots: 720, heightDots: 480, dpi: 300 });
    expect(next.elements[0]).toMatchObject({ x: 120, y: 60, width: 240, height: 120 });
  });

  it("200dpi와 203dpi는 같은 도트를 쓴다", () => {
    const doc = { ...newDoc(), elements: [rect("a", 81, 40, 160, 80)] };
    expect(changeDpi(doc, 200).elements).toBe(doc.elements);
  });
});

it("숫자 입력을 너그럽게 읽는다", () => {
  expect(["12.5", "12,5", " 3mm ", "-2", "", "가"].map(parseNumber)).toEqual([12.5, 12.5, 3, -2, null, null]);
});

it("큰 그림만 비율대로 줄인다", () => {
  expect(fitInside(4800, 1600, 480, 320)).toEqual({ width: 480, height: 160 });
  expect(fitInside(100, 50, 480, 320)).toEqual({ width: 100, height: 50 });
});

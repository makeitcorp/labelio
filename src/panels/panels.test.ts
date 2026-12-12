import { describe, expect, it } from "vitest";
import { newDoc, newElement } from "@/model/defaults";
import type { LabelElement, RectElement, TextElement } from "@/model/types";
import { alignElements, distributeElements, type BoundsOf } from "./arrange";
import { changeDpi, resizeLabel, setPrintRotation, swapLabel } from "./label-size";
import { insertAt, variableForColumn } from "./insert-var";
import { dropIndex, stepOrder } from "./layer-order";
import { fitInside } from "./load-image";
import { parseNumber } from "./number";
import { turnOnFit } from "./text-fit";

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

  it("해상도를 바꾸면 자동 줄임의 최소 크기도 같이 바뀐다", () => {
    const text = { ...newElement("text", 0, 0), width: 80, fit: { minFontSize: 16, maxLines: 2 } };
    const [el] = changeDpi({ ...newDoc(), elements: [text as TextElement] }, 300).elements;
    expect(el).toMatchObject({ width: 120, fit: { minFontSize: 24, maxLines: 2 } });
  });

  it("해상도를 바꾸면 바코드 막대와 글자도 같이 바뀐다", () => {
    const doc = { ...newDoc(), elements: [newElement("barcode", 8, 8)] };
    expect(changeDpi(doc, 300).elements[0]).toMatchObject({
      moduleWidth: 3,
      height: 120,
      textSize: 33,
    });
  });

  it("가로세로를 맞바꾸고 요소는 그대로 둔다", () => {
    const doc = { ...newDoc(), elements: [rect("a", 80, 40, 160, 80)] };
    const next = swapLabel(doc);
    expect(next.label).toMatchObject({ widthDots: 320, heightDots: 480 });
    expect(next.elements).toBe(doc.elements);
  });

  it("크기, 해상도, 가로세로를 바꿔도 인쇄 방향은 남는다", () => {
    const doc = setPrintRotation(newDoc(), 90);
    expect(doc.label.printRotation).toBe(90);
    for (const next of [resizeLabel(doc, 50, 30), changeDpi(doc, 300), swapLabel(doc)]) {
      expect(next.label.printRotation).toBe(90);
    }
  });

  it("인쇄 방향 0도는 값을 남기지 않는다", () => {
    const doc = setPrintRotation(setPrintRotation(newDoc(), 270), 0);
    expect("printRotation" in doc.label).toBe(false);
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

describe("열 넣기", () => {
  it("고른 자리를 바꾸고 커서를 바로 뒤에 둔다", () => {
    expect(insertAt("이름: 님", { start: 4, end: 4 }, "{{이름}}")).toEqual({
      text: "이름: {{이름}}님",
      caret: 10,
    });
    expect(insertAt("abc", { start: 1, end: 2 }, "X")).toEqual({ text: "aXc", caret: 2 });
  });

  it("커서를 둔 적이 없거나 범위가 낡았으면 끝에 넣는다", () => {
    expect(insertAt("abc", null, "X").text).toBe("abcX");
    expect(insertAt("a", { start: 9, end: 12 }, "X")).toEqual({ text: "aX", caret: 2 });
  });

  it("보통은 열 이름 그대로 쓴다", () => {
    expect(variableForColumn("이름", ["이름", "번호"], [], undefined)).toEqual({ name: "이름" });
  });

  it("같은 이름이 다른 열에 연결돼 있으면 그 연결을 건드리지 않는다", () => {
    const merge = { columnOf: { 이름: "번호" }, copiesColumn: "장수" };
    const out = variableForColumn("이름", ["이름", "번호"], ["이름"], merge);
    expect(out).toEqual({
      name: "이름 2",
      merge: { columnOf: { 이름: "번호", "이름 2": "이름" }, copiesColumn: "장수" },
    });
  });

  it("이 열에 이미 연결된 변수가 있으면 그것을 쓴다", () => {
    const merge = { columnOf: { 이름: "번호", 성명: "이름" } };
    expect(variableForColumn("이름", ["이름", "번호"], ["이름", "성명"], merge)).toEqual({
      name: "성명",
    });
  });

  it("열 이름에 중괄호가 있으면 뺀 이름으로 연결한다", () => {
    expect(variableForColumn("{코드}", ["{코드}"], [], undefined)).toEqual({
      name: "코드",
      merge: { columnOf: { 코드: "{코드}" } },
    });
  });
});

describe("자동 줄임 켜기", () => {
  const text = { ...newElement("text", 80, 0), fontSize: 40, lineHeight: 1.2 } as TextElement;

  it("지금 폭을 쓰되 라벨 밖으로 나가면 라벨 끝까지로 자른다", () => {
    expect(turnOnFit(text, { width: 100, height: 48 }, label)).toEqual({
      width: 100,
      fit: { minFontSize: 20, maxLines: 1 },
    });
    expect(turnOnFit(text, { width: 900, height: 48 }, label).width).toBe(400);
    expect(turnOnFit({ ...text, rotation: 90 }, { width: 900, height: 48 }, label).width).toBe(320);
  });

  it("정해 둔 폭과 지금 줄 수는 지킨다", () => {
    const out = turnOnFit({ ...text, width: 200 }, { width: 200, height: 96 }, label);
    expect(out).toMatchObject({ width: 200, fit: { maxLines: 2 } });
  });

  it("최소 크기는 글자 크기를 넘지 않는다", () => {
    expect(turnOnFit({ ...text, fontSize: 8 }, { width: 50, height: 10 }, label).fit.minFontSize).toBe(8);
  });
});

describe("stepOrder", () => {
  const items = ["a", "b", "c", "d"].map((id) => ({ id }));
  const order = (ids: string[], direction: "forward" | "backward") =>
    stepOrder(items, ids, direction)
      .map((el) => el.id)
      .join("");

  it("한 칸씩 옮긴다", () => {
    expect(order(["b"], "forward")).toBe("acbd");
    expect(order(["b"], "backward")).toBe("bacd");
  });

  it("여러 개면 서로의 순서를 지킨다", () => {
    expect(order(["a", "b"], "forward")).toBe("cabd");
    expect(order(["b", "d"], "backward")).toBe("badc");
    expect(order(["b", "d"], "forward")).toBe("acbd");
  });

  it("더 갈 곳이 없으면 받은 배열을 그대로 돌려준다", () => {
    expect(stepOrder(items, ["c", "d"], "forward")).toBe(items);
    expect(stepOrder(items, ["a"], "backward")).toBe(items);
    expect(stepOrder(items, [], "forward")).toBe(items);
  });
});

import { describe, expect, it } from "vitest";
import { newDoc, newElement } from "@/model/defaults";
import type { ElementType, LabelDoc } from "@/model/types";
import { fileTitle, safeFileName } from "./file-name";
import { parseLabelDoc, serializeLabelDoc } from "./parse-doc";

const TYPES: ElementType[] = ["text", "qr", "line", "rect", "image"];

function fullDoc(): LabelDoc {
  return { ...newDoc(), elements: TYPES.map((t, i) => newElement(t, i * 10, 5)) };
}

const broken = (change: (d: any) => void) => {
  const d = JSON.parse(serializeLabelDoc(fullDoc()));
  change(d);
  return () => parseLabelDoc(JSON.stringify(d));
};

describe("parseLabelDoc", () => {
  it("저장한 문서를 그대로 되읽는다", () => {
    const doc = fullDoc();
    expect(parseLabelDoc(serializeLabelDoc(doc))).toEqual(doc);
  });

  it("이름·잠금·숨김과 글상자 폭을 지킨다", () => {
    const doc = fullDoc();
    doc.elements[0] = { ...doc.elements[0], name: "제목", locked: true, hidden: false, width: 200 } as any;
    expect(parseLabelDoc(serializeLabelDoc(doc))).toEqual(doc);
  });

  it("JSON이 아니거나 다른 JSON이면 거절한다", () => {
    expect(() => parseLabelDoc("{")).toThrow("깨졌습니다");
    expect(() => parseLabelDoc("[]")).toThrow("라벨리오");
    expect(() => parseLabelDoc("null")).toThrow("라벨리오");
    expect(() => parseLabelDoc('{"name":"x"}')).toThrow("라벨리오");
  });

  it("버전·필수 필드·요소 종류가 틀리면 거절한다", () => {
    expect(broken((d) => (d.version = 2))).toThrow("버전");
    expect(broken((d) => delete d.label)).toThrow("라벨 크기");
    expect(broken((d) => (d.label.widthDots = 0))).toThrow("widthDots");
    expect(broken((d) => (d.label.heightDots = 1e9))).toThrow("heightDots");
    expect(broken((d) => delete d.mono)).toThrow("흑백 변환");
    expect(broken((d) => (d.elements = {}))).toThrow("요소 목록");
    expect(broken((d) => (d.elements[1].type = "barcode"))).toThrow("2번째 요소");
    expect(broken((d) => delete d.elements[0].text)).toThrow("1번째 요소의 text");
    expect(broken((d) => (d.elements[0].x = "10"))).toThrow("x 값");
    expect(broken((d) => (d.elements[0].rotation = 45))).toThrow("rotation");
  });

  it("바깥 주소의 그림은 거절한다", () => {
    expect(broken((d) => (d.elements[4].src = "https://example.com/a.png"))).toThrow("그림");
  });

  it("소수 좌표는 정수로 맞추고 겹친 id는 새로 만든다", () => {
    const d = fullDoc();
    d.elements[0].x = 3.6;
    d.elements[1].id = d.elements[0].id;
    const parsed = parseLabelDoc(JSON.stringify(d));
    expect(parsed.elements[0].x).toBe(4);
    expect(new Set(parsed.elements.map((e) => e.id)).size).toBe(5);
  });
});

describe("파일 이름", () => {
  it("쓸 수 없는 문자를 바꾼다", () => {
    expect(safeFileName("60/40: 자산")).toBe("60_40_ 자산");
    expect(safeFileName("  ")).toBe("라벨");
  });
  it("경로에서 이름만 뽑는다", () => {
    expect(fileTitle("/tmp/자산 라벨.labelio.json")).toBe("자산 라벨");
    expect(fileTitle("C:\\tmp\\a.json")).toBe("a");
  });
});

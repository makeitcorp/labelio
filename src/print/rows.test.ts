import { describe, expect, it } from "vitest";
import type { PrinterProfile, PrinterStatus } from "@/ipc/commands";
import { parsePrinterForm, printWarnings } from "./checks";
import { countIncomplete, fillColumn, MAX_ROWS, numberRange, parseIntIn, parsePaste } from "./rows";

describe("parsePaste", () => {
  it("탭과 쉼표로 나누고 빈 줄은 버린다", () => {
    expect(parsePaste("A-1\t서버\r\n\r\nA-2, 노트북 \n", ["번호", "이름"])).toEqual({
      rows: [
        { 번호: "A-1", 이름: "서버" },
        { 번호: "A-2", 이름: "노트북" },
      ],
      mismatched: [],
    });
  });
  it("변수가 하나면 쉼표를 값으로 둔다", () => {
    expect(parsePaste("1층, 창고", ["위치"]).rows).toEqual([{ 위치: "1층, 창고" }]);
  });
  it("따옴표 안의 쉼표와 겹따옴표를 지킨다", () => {
    expect(parsePaste('"a,b","c ""d"""', ["x", "y"]).rows).toEqual([{ x: "a,b", y: 'c "d"' }]);
  });
  it("탭으로 나눈 줄의 쉼표와 빈 칸을 지킨다", () => {
    expect(parsePaste("\ta,b", ["x", "y"]).rows).toEqual([{ x: "", y: "a,b" }]);
  });
  it("칸 수가 다른 줄을 알려 주고 모자란 칸은 비운다", () => {
    const r = parsePaste("1,2\n3\n4,5,6", ["x", "y"]);
    expect(r.mismatched).toEqual([2, 3]);
    expect(r.rows[1]).toEqual({ x: "3", y: "" });
  });
});

describe("numberRange", () => {
  it("접두와 자릿수를 붙인다", () => {
    expect(numberRange({ prefix: "A-", start: 9, end: 11, digits: 3 })).toEqual([
      "A-009",
      "A-010",
      "A-011",
    ]);
  });
  it("자릿수보다 긴 번호는 자르지 않는다", () => {
    expect(numberRange({ prefix: "", start: 99, end: 100, digits: 2 })).toEqual(["99", "100"]);
  });
  it("잘못된 범위를 거절한다", () => {
    const base = { prefix: "", start: 1, end: 2, digits: 1 };
    expect(() => numberRange({ ...base, end: 0 })).toThrow("작습니다");
    expect(() => numberRange({ ...base, start: 1.5 })).toThrow("정수");
    expect(() => numberRange({ ...base, end: NaN })).toThrow("정수");
    expect(() => numberRange({ ...base, digits: 0 })).toThrow("자릿수");
    expect(() => numberRange({ ...base, end: MAX_ROWS + 1 })).toThrow("까지");
    expect(numberRange({ ...base, end: MAX_ROWS })).toHaveLength(MAX_ROWS);
  });
});

describe("줄 다루기", () => {
  it("번호를 채우며 다른 값은 이어 쓴다", () => {
    expect(fillColumn([{ n: "", loc: "A" }], "n", ["1", "2"])).toEqual([
      { n: "1", loc: "A" },
      { n: "2", loc: "A" },
    ]);
    expect(fillColumn([], "n", ["1"])).toEqual([{ n: "1" }]);
  });
  it("빈 값이 있는 줄을 센다", () => {
    expect(countIncomplete([{ a: "1" }, { a: " " }, {}], ["a"])).toBe(2);
  });
  it("정수 입력을 읽는다", () => {
    expect(parseIntIn("12", 1, 99)).toBe(12);
    for (const bad of ["", "0", "100", "1.5", "-1", "1e1"]) {
      expect(parseIntIn(bad, 1, 99)).toBeNull();
    }
  });
});

const printer: PrinterProfile = {
  id: "p",
  name: "예시",
  driver: "zpl_tcp",
  host: "192.0.2.10",
  port: 9100,
  dpi: 203,
};
const ready: PrinterStatus = {
  online: true,
  ready: true,
  paused: false,
  paperOut: false,
  ribbonOut: false,
  headOpen: false,
  labelWidthDots: 480,
  labelLengthDots: 320,
  message: "준비됨",
};

describe("printWarnings", () => {
  const label = { widthDots: 480, heightDots: 320, dpi: 203 };
  it("문제가 없으면 비어 있다", () => {
    expect(printWarnings(label, printer, ready)).toEqual([]);
    expect(printWarnings(label, { ...printer, dpi: 200 }, null)).toEqual([]);
  });
  it("준비 안 됨·폭·dpi 차이를 알린다", () => {
    const status = { ...ready, ready: false, labelWidthDots: 832, message: "용지 없음" };
    const w = printWarnings(label, { ...printer, dpi: 300 }, status);
    expect(w).toHaveLength(3);
    expect(w[0]).toBe("용지 없음");
    expect(w[1]).toContain("104mm");
  });
});

describe("parsePrinterForm", () => {
  const form = { name: " 예시 ", host: " 192.0.2.10 ", port: "9100", dpi: 203 };
  it("앞뒤 공백을 빼고 숫자로 바꾼다", () => {
    expect(parsePrinterForm(form)).toEqual({ name: "예시", host: "192.0.2.10", port: 9100, dpi: 203 });
  });
  it("빠지거나 잘못된 값을 거절한다", () => {
    expect(() => parsePrinterForm({ ...form, name: " " })).toThrow("이름");
    expect(() => parsePrinterForm({ ...form, host: "" })).toThrow("호스트");
    expect(() => parsePrinterForm({ ...form, host: "http://192.0.2.10" })).toThrow("주소만");
    expect(() => parsePrinterForm({ ...form, port: "70000" })).toThrow("포트");
  });
});

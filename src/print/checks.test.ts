import { describe, expect, it } from "vitest";
import type { PrinterProfile, PrinterStatus } from "@/ipc/commands";
import { parsePrinterForm, printWarnings } from "./checks";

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
  it("돌려 보내면 돌린 뒤의 폭으로 비교한다", () => {
    const turned = { ...label, printRotation: 90 as const };
    expect(printWarnings(turned, printer, { ...ready, labelWidthDots: 320 })).toEqual([]);
    expect(printWarnings(turned, printer, ready)).toEqual([expect.stringContaining("320도트")]);
    expect(printWarnings({ ...label, printRotation: 180 }, printer, ready)).toEqual([]);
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

import { describe, expect, it } from "vitest";
import type { PrinterProfile, PrinterStatus } from "@/ipc/commands";
import { printWarnings, rollFit, rollKey } from "./checks";

const printer: PrinterProfile = {
  id: "p",
  name: "예시",
  language: "zpl",
  transport: { kind: "tcp", host: "192.0.2.10", port: 9100 },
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

  it("님봇은 끼워진 용지와 길이가 다르면 알린다", () => {
    const niimbot = { ...printer, language: "niimbot" };
    const roll = { ...ready, labelWidthDots: label.widthDots, labelLengthDots: label.heightDots + 80 };
    expect(printWarnings(label, niimbot, roll)).toEqual([expect.stringContaining("라벨 길이가")]);
    expect(printWarnings(label, printer, roll)).toEqual([]);
  });

  it("끼워진 용지와 다르면 맞춘 크기를 내놓고, 돌려서 맞으면 그대로 둔다", () => {
    const roll = { ...ready, labelWidthDots: 360, labelLengthDots: 640 };
    expect(rollFit(label, roll)).toEqual({ widthDots: 360, heightDots: 640, dpi: label.dpi });
    expect(rollFit({ ...label, widthDots: 640, heightDots: 360, printRotation: 90 }, roll)).toBeNull();
    expect(rollFit(label, ready)).toBeNull();
    expect(rollFit(label, null)).toBeNull();
  });

  it("센서로 잰 길이가 조금 다른 것은 같은 용지로 보고, 1mm 다르면 다른 용지로 본다", () => {
    expect(rollFit(label, { ...ready, labelLengthDots: 322 })).toBeNull();
    expect(rollFit(label, { ...ready, labelLengthDots: 328 })).toMatchObject({ heightDots: 328 });
  });

  it("님봇이 아니면 인쇄가 남긴 폭만 바뀐 것을 용지 교체로 보지 않는다", () => {
    const other = { ...ready, labelWidthDots: 400 };
    expect(rollKey("zpl", other)).toBe(rollKey("zpl", ready));
    expect(rollKey("niimbot", other)).not.toBe(rollKey("niimbot", ready));
    expect(rollKey("zpl", { ...ready, labelLengthDots: 240 })).not.toBe(rollKey("zpl", ready));
    expect(rollKey("zpl", null)).toBeNull();
  });
});

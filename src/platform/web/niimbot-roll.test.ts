import { describe, expect, it, vi } from "vitest";
import { lookupRollSize, parseRoll, rollLeft, rollStatus } from "./niimbot-roll";

const hex = (text: string) => Uint8Array.from(text.split(" ").map((b) => parseInt(b, 16)));
const text = (value: string) => [value.length, ...[...value].map((c) => c.charCodeAt(0))];
const UID = [0x88, 1, 2, 3, 4, 5, 0, 0];

/** 실물 응답과 같은 모양: 장수 칸과 덧붙은 네 바이트가 있다 */
const NEW = Uint8Array.from([
  ...UID,
  ...text("0000000000017"),
  ...text("EX0A000000000001"),
  ...[0x00, 0x72, 0x00, 0x0d, 0x01, 0x00, 0x5f],
  ...UID,
  ...[0, 0, 0, 0],
]);
const OLD = Uint8Array.from([...UID, ...text("0000000000017"), ...text("EX0A"), 0, 100, 0, 4, 1, ...UID]);

describe("님봇 롤 태그", () => {
  it("덧붙은 칸이 있는 새 펌웨어 응답을 읽는다", () => {
    expect(parseRoll(NEW)).toEqual({
      barcode: "0000000000017",
      serial: "EX0A000000000001",
      total: 114,
      used: 13,
      nominal: 95,
    });
  });

  it("장수 칸이 없는 옛 응답은 한도로 센다", () => {
    const roll = parseRoll(OLD)!;
    expect(roll.nominal).toBeNull();
    expect(rollLeft(roll)).toBe(96);
  });

  it("태그가 없으면 null", () => {
    expect(parseRoll(hex("00"))).toBeNull();
  });

  it("남은 장수는 적힌 장수에서 뺀다", () => {
    expect(rollLeft(parseRoll(NEW)!)).toBe(82);
  });
});

describe("롤 상태", () => {
  const roll = parseRoll(NEW)!;

  it("크기와 남은 장수를 알려 준다", () => {
    const status = rollStatus(roll, { name: "", widthMm: 45, heightMm: 80 }, 203);
    expect(status.message).toBe("용지 45 x 80mm, 82장 남음");
    expect(status).toMatchObject({ ready: true, labelWidthDots: 360, labelLengthDots: 640 });
  });

  it("크기를 못 찾아도 장수는 알려 준다", () => {
    expect(rollStatus(roll, null, 203)).toMatchObject({
      message: "용지 크기 모름, 82장 남음",
      labelWidthDots: null,
    });
  });

  it("적힌 장수를 넘겨도 여유분이 있으면 막지 않는다", () => {
    expect(rollStatus({ ...roll, used: 100 }, null, 203)).toMatchObject({ ready: true, paperOut: false });
    expect(rollStatus({ ...roll, used: 114 }, null, 203)).toMatchObject({ ready: false, paperOut: true });
  });

  it("태그를 못 읽어도 인쇄는 할 수 있다", () => {
    expect(rollStatus(null, null, 203).ready).toBe(true);
  });
});

describe("롤 크기 조회", () => {
  const reply = (body: unknown, ok = true) =>
    vi.fn(async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

  it("바코드로 물어 크기를 받는다", async () => {
    const fetcher = reply({ data: { name: "R45*80", width: 45, height: 80 } });
    expect(await lookupRollSize("0000000000017", fetcher)).toEqual({ name: "R45*80", widthMm: 45, heightMm: 80 });
    const [, init] = vi.mocked(fetcher).mock.calls[0];
    expect(JSON.parse(init!.body as string)).toEqual({ oneCode: "0000000000017" });
  });

  it("돌려 찍는 롤은 가로세로를 바꾼다", async () => {
    const fetcher = reply({ data: { width: 30, height: 50, rotate: 270 } });
    expect(await lookupRollSize("1", fetcher)).toMatchObject({ widthMm: 50, heightMm: 30 });
  });

  it("못 찾거나 실패하면 null", async () => {
    expect(await lookupRollSize("1", reply({ data: null }))).toBeNull();
    expect(await lookupRollSize("1", reply({}, false))).toBeNull();
    const broken = vi.fn(async () => Promise.reject(new Error("offline"))) as unknown as typeof fetch;
    expect(await lookupRollSize("1", broken)).toBeNull();
    expect(await lookupRollSize("", broken)).toBeNull();
  });
});

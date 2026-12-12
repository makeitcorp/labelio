import { describe, expect, it, vi } from "vitest";
import type { DataTable } from "@/model/data";
import { newDoc, newElement } from "@/model/defaults";
import type { LabelDoc, MergeSettings, TextElement } from "@/model/types";
import { checkJob, formatRows, makeJob } from "./job";

const doc = (text: string, merge?: MergeSettings): LabelDoc => ({
  ...newDoc(),
  elements: [{ ...newElement("text", 0, 0), text } as TextElement],
  merge,
});
const table: DataTable = {
  columns: ["이름", "장수"],
  rows: [
    ["홍", "2"],
    ["", "1"],
    ["이", "0"],
    ["박", "많이"],
  ],
  sourceName: "테스트",
};
const all = table.rows.map(() => true);
const noIssues = () => [];
const textOf = (d: LabelDoc) => (d.elements[0] as TextElement).text;

describe("makeJob", () => {
  it("표가 없으면 지금 문서 한 장이고 값이 없는 변수를 알린다", () => {
    const job = makeJob(doc("{{a}} {{b}}"), null, [], { a: "1" });
    expect(job.rows).toEqual([{ row: { a: "1" }, copies: 1, sourceRow: 0 }]);
    expect(job.filledVars).toEqual(["a"]);
    expect(job.notices).toEqual([expect.stringContaining("「b」")]);
    expect(makeJob(doc("고정"), null, [], null).notices).toEqual([]);
  });
  it("체크한 행만 쓰고 장수 열을 읽는다", () => {
    const merge = { columnOf: {}, copiesColumn: "장수" };
    const job = makeJob(doc("{{이름}}", merge), table, [true, false, true, true], null);
    expect(job.rows).toEqual([{ row: { 이름: "홍" }, copies: 2, sourceRow: 0 }]);
    expect(job.problems.map((p) => p.sourceRow)).toEqual([3]);
    expect(job.usesCopiesColumn).toBe(true);
  });
  it("연결 안 된 변수와 표에 없는 장수 열을 알린다", () => {
    const merge = { columnOf: {}, copiesColumn: "수량" };
    const job = makeJob(doc("{{이름}}{{주소}}", merge), table, all, null);
    expect(job.usesCopiesColumn).toBe(false);
    expect(job.notices).toEqual([
      expect.stringContaining("「주소」"),
      expect.stringContaining("「수량」"),
    ]);
    expect(job.filledVars).toEqual(["이름"]);
  });
});

describe("checkJob", () => {
  it("같은 문제를 묶고 막는 문제를 앞에 둔다", async () => {
    const merge = { columnOf: {}, copiesColumn: "장수" };
    const job = makeJob(doc("{{이름}}", merge), table, all, null);
    const overflow = { message: "넘침", blocking: true };
    const result = await checkJob(
      job,
      (d) => [{ message: "밖", blocking: false }, ...(textOf(d) === "홍" ? [overflow, overflow] : [])],
      () => {},
      () => false,
    );
    expect(result?.map((f) => [f.blocking, f.sourceRows])).toEqual([
      [true, [3]],
      [true, [0]],
      [false, [0, 1]],
      [false, [1]],
    ]);
    expect(result?.[1].message).toBe("넘침");
  });
  it("빈 QR을 알린다", async () => {
    const qr = { ...newElement("qr", 0, 0), content: "" } as LabelDoc["elements"][0];
    const run = (hidden: boolean) =>
      checkJob(
        makeJob({ ...newDoc(), elements: [{ ...qr, hidden }] }, null, [], null),
        noIssues,
        () => {},
        () => false,
      );
    expect(await run(false)).toEqual([
      { message: expect.stringContaining("QR"), blocking: false, sourceRows: [0] },
    ]);
    expect(await run(true)).toEqual([]);
  });
  it("오래 걸리면 자리를 내주며 진행을 알리고, 취소되면 멈춘다", async () => {
    const many = { ...table, rows: Array.from({ length: 50 }, () => ["홍", ""]) };
    const job = makeJob(doc("{{이름}}"), many, many.rows.map(() => true), null);
    const slow = () => {
      const until = performance.now() + 5;
      while (performance.now() < until);
      return [];
    };
    const progress = vi.fn();
    let cancelled = false;
    setTimeout(() => (cancelled = true), 0);
    expect(await checkJob(job, slow, progress, () => cancelled)).toBeNull();
    expect(progress).toHaveBeenCalled();
  });
});

it("행 번호를 1부터 세고 많으면 줄인다", () => {
  expect(formatRows([2, 4])).toBe("3, 5행");
  expect(formatRows([0, 1, 2, 3], 2)).toBe("1, 2행 외 2개");
});

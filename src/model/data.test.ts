import { describe, expect, it } from "vitest";
import { buildRows, parseCopies, resolveColumns, totalLabels, type DataTable } from "./data";

const table: DataTable = {
  columns: ["이름", "번호", "장수"],
  rows: [
    ["홍길동", "001", "2"],
    ["김철수", "002", ""],
    ["이영희", "003", "0"],
    ["박민수", "004", "많이"],
  ],
  sourceName: "테스트",
};

describe("resolveColumns", () => {
  it("이름이 같은 열을 자동으로 잇는다", () => {
    expect(resolveColumns(["번호", "없음"], table.columns, undefined)).toEqual({
      번호: "번호",
      없음: null,
    });
  });
  it("저장된 연결이 표에 있으면 그것을 쓴다", () => {
    const merge = { columnOf: { 코드: "번호", 이름: "사라진 열" } };
    expect(resolveColumns(["코드", "이름"], table.columns, merge)).toEqual({
      코드: "번호",
      이름: "이름",
    });
  });
});

describe("parseCopies", () => {
  it("빈 칸은 1, 0은 0, 숫자가 아니면 null", () => {
    expect(parseCopies("")).toBe(1);
    expect(parseCopies(" 3 ")).toBe(3);
    expect(parseCopies("0")).toBe(0);
    expect(parseCopies("1.5")).toBeNull();
    expect(parseCopies("-1")).toBeNull();
    expect(parseCopies("1000")).toBeNull();
  });
});

describe("buildRows", () => {
  it("열 순서와 무관하게 변수에 값을 넣는다", () => {
    const { rows } = buildRows(table, [0], ["번호", "이름"], undefined);
    expect(rows).toEqual([{ row: { 번호: "001", 이름: "홍길동" }, copies: 1, sourceRow: 0 }]);
  });
  it("장수 열: 0은 건너뛰고 잘못된 값은 문제로 올린다", () => {
    const merge = { columnOf: {}, copiesColumn: "장수" };
    const { rows, problems } = buildRows(table, [0, 1, 2, 3], ["이름"], merge);
    expect(rows.map((r) => [r.sourceRow, r.copies])).toEqual([
      [0, 2],
      [1, 1],
    ]);
    expect(problems.map((p) => p.sourceRow)).toEqual([3]);
    expect(totalLabels(rows)).toBe(3);
  });
  it("연결되지 않은 변수는 값을 넣지 않아 원문이 남는다", () => {
    const { rows } = buildRows(table, [1], ["없음"], undefined);
    expect(rows[0].row).toEqual({});
  });
});

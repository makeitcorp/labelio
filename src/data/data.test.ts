import { beforeEach, describe, expect, it, vi } from "vitest";
import type { TableRead } from "@/ipc/commands";
import { MAX_PRINT_ROWS, type DataTable } from "@/model/data";
import { newDoc, newElement } from "@/model/defaults";
import type { LabelDoc } from "@/model/types";
import { platform } from "@/platform";
import { useDataStore } from "@/store/data-store";
import { suggestCopiesColumn } from "./column-links";
import { parseIntIn } from "./int";
import { parsePaste } from "./paste";
import { previewRowOf, sameRow } from "./preview-row";
import { editTable, loadFile, replaceTable, useSourceStore } from "./source-store";
import {
  addColumn,
  addRow,
  fillColumn,
  hasHandInput,
  manualTable,
  numberRange,
  removeRow,
  searchRows,
  setCell,
  uniqueColumns,
} from "./table";

vi.mock("@/platform", async () => {
  const { memoryPlatform } = await import("@/platform/memory");
  return { platform: memoryPlatform() };
});
const readTable = vi.spyOn(platform, "readTable");

describe("parsePaste", () => {
  const rows = (text: string, vars: string[], header?: boolean) =>
    parsePaste(text, vars, header).rows;

  it("탭과 쉼표로 나누고 빈 줄은 버린다", () => {
    expect(parsePaste("A-1\t서버\r\n\r\nA-2, 노트북 \n", ["번호", "이름"])).toEqual({
      columns: ["번호", "이름"],
      rows: [
        ["A-1", "서버"],
        ["A-2", "노트북"],
      ],
      mismatched: [],
      hasHeader: false,
    });
  });
  it("변수가 하나면 쉼표를 값으로 둔다", () => {
    expect(rows("1층, 창고", ["위치"])).toEqual([["1층, 창고"]]);
    expect(rows('"안녕", 친구', ["x"])).toEqual([['"안녕", 친구']]);
  });
  it("변수가 하나여도 머리글에 열이 더 있으면 나눈다", () => {
    expect(parsePaste("이름,장수\n홍,2", ["이름"])).toMatchObject({
      columns: ["이름", "장수"],
      rows: [["홍", "2"]],
      hasHeader: true,
    });
  });
  it("따옴표 안의 줄바꿈·구분자·겹따옴표는 값이다", () => {
    const v = ["x", "y"];
    expect(rows('"가\n나"\tx\n다\ty', v)).toEqual([
      ["가\n나", "x"],
      ["다", "y"],
    ]);
    expect(rows('x,"가\r\n나"\r\n', v)).toEqual([["x", "가\n나"]]);
    expect(rows('"a,b","c ""d"""', v)).toEqual([["a,b", 'c "d"']]);
    expect(rows('"a\tb"\t"c ""d""\n,"', v)).toEqual([["a\tb", 'c "d"\n,']]);
    expect(rows("\ta,b", v)).toEqual([["", "a,b"]]);
    expect(rows('"가\n나"\n다', ["x"])).toEqual([["가\n나"], ["다"]]);
  });
  it("감싼 칸이 아닌 따옴표는 글자로 두고 다음 줄을 삼키지 않는다", () => {
    expect(rows('27" 모니터\tA\n"열림\tB\n"인용" 뒤\tC', ["x", "y"])).toEqual([
      ['27" 모니터', "A"],
      ['"열림', "B"],
      ['"인용" 뒤', "C"],
    ]);
  });
  it("칸 수가 다른 행은 원문의 줄 번호로 알리고 칸을 맞춘다", () => {
    const r = parsePaste('"가\n나",1\n\n다\n1,2,3', ["x", "y"]);
    expect(r.mismatched).toEqual([4, 5]);
    expect(r.columns).toEqual(["x", "y", "열 3"]);
    expect(r.rows[1]).toEqual(["다", "", ""]);
  });
  it("첫 행에 변수 이름이 모두 있으면 머리글이다", () => {
    expect(parsePaste('\n 번호 \t" 이름 "\t장수\n1\t홍\t3', ["이름", "번호"])).toMatchObject({
      columns: ["번호", "이름", "장수"],
      rows: [["1", "홍", "3"]],
      hasHeader: true,
    });
    expect(parsePaste("이름,1", ["이름", "번호"]).hasHeader).toBe(false);
    expect(parsePaste("홍,1\n이름,번호", ["이름", "번호"]).hasHeader).toBe(false);
  });
  it("양식에 변수가 없으면 머리글로 보고, 사용자가 바꿀 수 있다", () => {
    expect(parsePaste("가,나\n1,2", []).columns).toEqual(["가", "나"]);
    expect(parsePaste("가,나\n1,2", [], false)).toMatchObject({
      columns: ["열 1", "열 2"],
      rows: [
        ["가", "나"],
        ["1", "2"],
      ],
    });
    expect(parsePaste("성명,코드\n홍,1", ["이름", "번호"], true).columns).toEqual(["성명", "코드"]);
  });
  it("빈 입력은 빈 표다", () => {
    expect(parsePaste("", ["x"])).toMatchObject({ rows: [], hasHeader: false });
  });
});

const table: DataTable = {
  columns: ["번호", "이름"],
  rows: [
    ["1", "Kim"],
    ["2", "이"],
  ],
  sourceName: "붙여넣기",
};

describe("표 고치기", () => {
  it("열 이름이 비거나 겹치지 않게 한다", () => {
    expect(uniqueColumns(["a", "", "a", "a (2)", " a "])).toEqual([
      "a",
      "열 2",
      "a (3)",
      "a (2)",
      "a (4)",
    ]);
  });
  it("칸·행·열을 바꾸고 원본은 그대로 둔다", () => {
    expect(setCell(table, 1, 0, "9").rows).toEqual([
      ["1", "Kim"],
      ["9", "이"],
    ]);
    expect(addRow(table).rows[2]).toEqual(["", ""]);
    expect(removeRow(table, 0).rows).toEqual([["2", "이"]]);
    expect(addColumn(table, "장수").rows[0]).toEqual(["1", "Kim", ""]);
    expect(addColumn(table, "이름")).toBe(table);
    expect(table.rows).toHaveLength(2);
  });
  it("번호를 채울 때 한 행뿐이면 이어 쓰고, 여러 행이면 빈 행으로 늘린다", () => {
    expect(fillColumn(table, "번호", ["A", "B", "C"]).rows).toEqual([
      ["A", "Kim"],
      ["B", "이"],
      ["C", ""],
    ]);
    expect(fillColumn({ ...table, rows: [["1", "Kim"]] }, "번호", ["A", "B"]).rows).toEqual([
      ["A", "Kim"],
      ["B", "Kim"],
    ]);
    expect(fillColumn({ ...table, rows: [] }, "번호", ["A"]).rows).toEqual([["A", ""]]);
  });
  it("찾는 값이 있는 행만 고른다", () => {
    expect(searchRows(table.rows, " kim ")).toEqual([0]);
    expect(searchRows(table.rows, "")).toEqual([0, 1]);
    expect(searchRows(table.rows, "없음")).toEqual([]);
  });
  it("직접 입력 표", () => {
    expect(manualTable(["a", "b"], { b: "2" }).rows).toEqual([["", "2"]]);
    expect(manualTable([], null).columns).toEqual(["열 1"]);
    expect(hasHandInput(manualTable(["a"], null))).toBe(false);
    expect(hasHandInput(table)).toBe(true);
    expect(hasHandInput({ ...table, path: "/tmp/a.csv" })).toBe(false);
  });
});

describe("장수 열 권하기", () => {
  it("장수를 뜻하는 이름을 대소문자와 앞뒤 빈칸에 상관없이 찾고 원래 이름을 돌려준다", () => {
    for (const name of ["장수", "수량", "매수", "copies", "Copies", "QTY", " Qty "]) {
      expect(suggestCopiesColumn(["이름", name])).toBe(name);
    }
  });
  it("여럿이면 열 순서와 상관없이 「장수」를 먼저 권한다", () => {
    expect(suggestCopiesColumn(["qty", "수량", "장수"])).toBe("장수");
  });
  it("이름의 일부만 같거나 없으면 권하지 않는다", () => {
    expect(suggestCopiesColumn(["이름", "재고 수량", "수량 (2)"])).toBeNull();
    expect(suggestCopiesColumn([])).toBeNull();
  });
});

describe("번호 범위와 정수 입력", () => {
  const base = { prefix: "", start: 1, end: 2, digits: 1 };
  it("접두와 자릿수를 붙이고 긴 번호는 자르지 않는다", () => {
    expect(numberRange({ prefix: "A-", start: 9, end: 10, digits: 3 })).toEqual(["A-009", "A-010"]);
    expect(numberRange({ ...base, start: 99, end: 100, digits: 2 })).toEqual(["99", "100"]);
  });
  it("잘못된 범위를 거절한다", () => {
    expect(() => numberRange({ ...base, end: 0 })).toThrow("작습니다");
    expect(() => numberRange({ ...base, end: NaN })).toThrow("정수");
    expect(() => numberRange({ ...base, digits: 0 })).toThrow("자릿수");
    expect(() => numberRange({ ...base, end: MAX_PRINT_ROWS + 1 })).toThrow("까지");
  });
  it("정수 입력을 읽는다", () => {
    expect(parseIntIn("12", 1, 99)).toBe(12);
    for (const bad of ["", "0", "100", "1.5", "-1", "1e1"]) {
      expect(parseIntIn(bad, 1, 99)).toBeNull();
    }
  });
});

describe("미리보기 값", () => {
  const text = { ...newElement("text", 0, 0), text: "{{이름}} {{없음}}" } as LabelDoc["elements"][0];
  const doc: LabelDoc = {
    ...newDoc(),
    elements: [text],
    merge: { columnOf: {}, copiesColumn: "번호" },
  };
  it("장수가 0이거나 잘못된 행도 내용을 보여 준다", () => {
    expect(previewRowOf(doc, { ...table, rows: [["0", "홍"]] }, 0)).toEqual({ 이름: "홍" });
    expect(previewRowOf(doc, { ...table, rows: [["많이", "홍"]] }, 0)).toEqual({ 이름: "홍" });
  });
  it("연결된 변수가 없거나 행이 없으면 null", () => {
    expect(previewRowOf(newDoc(), table, 0)).toBeNull();
    expect(previewRowOf(doc, table, 9)).toBeNull();
  });
  it("같은 값인지 비교한다", () => {
    expect(sameRow({ a: "1" }, { a: "1" })).toBe(true);
    expect(sameRow({ a: "1" }, { b: "1" })).toBe(false);
    expect(sameRow(null, {})).toBe(false);
  });
});

describe("표 바꾸기", () => {
  const read = (over: Partial<TableRead>): TableRead => ({
    path: "/tmp/a.csv",
    fileName: "a.csv",
    kind: "csv",
    sheets: [],
    sheet: null,
    encoding: "utf-8",
    delimiter: ",",
    headerRow: true,
    skipRows: 0,
    columns: ["이름"],
    rows: [["홍"]],
    totalRows: 1,
    truncated: false,
    warnings: [],
    ...over,
  });

  beforeEach(() => replaceTable(null));

  it("읽은 파일을 표로 쓰고 설정을 기억한다", async () => {
    readTable.mockResolvedValueOnce(read({}));
    await loadFile("/tmp/a.csv", { encoding: "utf-8" });
    expect(useDataStore.getState().table).toMatchObject({ path: "/tmp/a.csv", rows: [["홍"]] });
    expect(useSourceStore.getState()).toMatchObject({
      options: { encoding: "utf-8" },
      file: { fileName: "a.csv" },
    });
  });

  it("늦게 온 옛 결과와 옛 오류는 버린다", async () => {
    let finish!: (r: TableRead) => void;
    let fail!: (e: string) => void;
    readTable
      .mockReturnValueOnce(new Promise((resolve) => (finish = resolve)))
      .mockReturnValueOnce(new Promise((_, reject) => (fail = reject)))
      .mockResolvedValueOnce(read({ rows: [["새것"]] }));
    const first = loadFile("/tmp/a.csv", {});
    const second = loadFile("/tmp/a.csv", {});
    await loadFile("/tmp/a.csv", {});
    finish(read({ rows: [["옛것"]] }));
    fail("옛 오류");
    await Promise.all([first, second]);
    expect(useDataStore.getState().table?.rows).toEqual([["새것"]]);
  });

  it("다시 읽기에 실패하면 지금 표와 설정을 지킨다", async () => {
    readTable.mockResolvedValueOnce(read({})).mockRejectedValueOnce("깨짐");
    await loadFile("/tmp/a.csv", {});
    await expect(loadFile("/tmp/a.csv", { skipRows: 9 })).rejects.toBe("깨짐");
    expect(useDataStore.getState().table?.rows).toEqual([["홍"]]);
    expect(useSourceStore.getState().options).toEqual({});
  });

  it("칸을 고쳐도 체크와 보고 있는 행은 남는다", () => {
    replaceTable(table);
    useDataStore.getState().setChecked(0, false);
    useDataStore.getState().setCurrentRow(1);
    editTable((t) => setCell(t, 0, 0, "x"));
    expect(useDataStore.getState()).toMatchObject({ checked: [false, true], currentRow: 1 });
  });
});

describe("붙여넣기 머리글 알아보기", () => {
  it("변수 이름과 다른 머리글도 아래에 숫자 열이 있으면 머리글로 본다", () => {
    const r = parsePaste("성명\t사번\t수량\n김, 철수\t00123\t2\n이영희\t00456\t", ["이름", "번호"]);
    expect(r.hasHeader).toBe(true);
    expect(r.columns).toEqual(["성명", "사번", "수량"]);
    expect(r.rows[0]).toEqual(["김, 철수", "00123", "2"]);
  });

  it("첫 행에 숫자가 있거나 숫자 열이 없으면 값으로 둔다", () => {
    expect(parsePaste("김철수\t001\n이영희\t002", ["이름", "번호"]).hasHeader).toBe(false);
    expect(parsePaste("사과\t빨강\n배\t노랑", ["이름", "색"]).hasHeader).toBe(false);
  });
});

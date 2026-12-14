import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { newDoc, newElement } from "@/model/defaults";
import type { ElementType, LabelDoc, LabelElement } from "@/model/types";
import { useDataStore } from "@/store/data-store";
import { useDocStore } from "@/store/doc-store";
import { SidePanel, Toolbox, TopBar } from ".";
import { Layers } from "./layers";

// 캔버스는 브라우저가 있어야 돌아간다. 여기서는 패널이 그려지는지만 본다
vi.mock("@/editor", () => ({
  elementBounds: (el: LabelElement) => ({
    x: el.x,
    y: el.y,
    width: el.type === "text" ? 900 : 100,
    height: 100,
  }),
  checkDoc: (doc: LabelDoc) =>
    doc.elements
      .filter((el) => el.type === "text")
      .map((el) => ({ elementId: el.id, kind: "outside-label", blocking: false, message: "라벨 밖" })),
}));
vi.mock("@/editor/assets", () => ({ useAssetsVersion: () => 0 }));
vi.mock("@/data", () => ({ DataControls: () => null }));
vi.mock("@/file", () => ({ FileControls: () => null }));
vi.mock("@/print", () => ({ PrintControls: () => null }));

const TYPES: ElementType[] = ["text", "qr", "barcode", "line", "rect", "image"];
const elements = TYPES.map((t) => ({ ...newElement(t, 8, 8), id: t }) as LabelElement);

// 서버 렌더링에서 zustand는 처음 상태를 읽으므로 그 객체를 바꿔 둔다
const setState = (selectedIds: string[], els = elements) =>
  Object.assign(useDocStore.getInitialState(), {
    doc: { ...newDoc(), elements: els },
    selectedIds,
  });
const render = (node: React.ReactNode) =>
  renderToString(<TooltipProvider>{node}</TooltipProvider>);

beforeEach(() => {
  setState([]);
});

it("선택이 없으면 라벨 설정을 보여 준다", () => {
  expect(render(<SidePanel />)).toContain("흑백 변환");
  expect(render(<SidePanel />)).toContain("가로세로 바꾸기");
});

it.each([
  ["text", "자간"],
  ["qr", "오류 복원 수준"],
  ["barcode", "막대 아래에 값 표시"],
  ["line", "끝점 가로"],
  ["rect", "모서리 둥글기"],
  ["image", "그림 바꾸기"],
])("%s 속성", (id, text) => {
  setState([id]);
  const html = render(<SidePanel />);
  expect(html).toContain(text);
  expect(html).toContain("위치 X");
});

it("여러 개를 고르면 간격 맞춤이 나온다", () => {
  setState(["text", "qr", "rect"]);
  expect(render(<SidePanel />)).toContain("가로 간격 같게");
});

it("잠긴 요소는 잠금 풀기만 보여 준다", () => {
  setState(["rect"], elements.map((el) => ({ ...el, locked: true })));
  const html = render(<SidePanel />);
  expect(html).toContain("잠금 풀기");
  expect(html).not.toContain("위치 X");
});

it("레이어는 맨 앞 요소가 위에 온다", () => {
  const html = render(<Layers />);
  expect(html.indexOf("그림")).toBeLessThan(html.indexOf("글자"));
});

it("상단 막대와 도구", () => {
  expect(render(<TopBar />)).toContain("새 라벨");
  expect(render(<Toolbox />)).toContain("글자 추가");
});

it("문제가 있으면 위쪽에 알리고, 글자가 길어서 나갔으면 자동 줄임을 권한다", () => {
  setState(["text"]);
  const html = render(<SidePanel />);
  expect(html.indexOf("라벨 밖")).toBeGreaterThan(-1);
  expect(html.indexOf("라벨 밖")).toBeLessThan(html.indexOf("글꼴"));
  expect(html).toContain("자동 줄임을 켜면");
  setState(["rect"]);
  expect(render(<SidePanel />)).not.toContain("라벨 밖");
});

it("자동 줄임이 켜져 있으면 최소 크기와 줄 수를 보여 준다", () => {
  const fitted = { ...elements[0], width: 200, fit: { minFontSize: 12, maxLines: 2 } };
  setState(["text"], [fitted as LabelElement]);
  const html = render(<SidePanel />);
  expect(html).toContain("최대 줄 수");
  expect(html).not.toContain("자동 줄임을 켜면");
});

it("표가 있든 없든 변수 넣기로 부른다", () => {
  setState(["text"]);
  expect(render(<SidePanel />)).toContain("변수 넣기");
  Object.assign(useDataStore.getInitialState(), {
    table: { columns: ["이름"], rows: [], sourceName: "붙여넣기" },
  });
  const html = render(<SidePanel />);
  expect(html).toContain("변수 넣기");
  expect(html).not.toContain("열 넣기");
});

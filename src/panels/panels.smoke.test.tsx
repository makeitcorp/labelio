import { renderToString } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { newDoc, newElement } from "@/model/defaults";
import type { ElementType, LabelElement } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { SidePanel, Toolbox, TopBar } from ".";
import { Layers } from "./layers";

// 캔버스는 브라우저가 있어야 돌아간다. 여기서는 패널이 그려지는지만 본다
vi.mock("@/editor", () => ({
  elementBounds: (el: LabelElement) => ({ x: el.x, y: el.y, width: 100, height: 100 }),
}));
vi.mock("@/file", () => ({ FileControls: () => null }));
vi.mock("@/print", () => ({ PrintControls: () => null }));

const TYPES: ElementType[] = ["text", "qr", "line", "rect", "image"];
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
});

it.each([
  ["text", "자간"],
  ["qr", "오류 복원 수준"],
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

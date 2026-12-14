import { describe, expect, it } from "vitest";
import { chipSpans, type LineLayout } from "./var-chips";

// 글자마다 10도트, 자간은 글자 수만큼 더한다 (Konva _getTextWidth와 같은 셈)
const measureWith = (spacing: number) => (s: string) => [...s].length * (10 + spacing);
const layout = (patch: Partial<LineLayout>): LineLayout => ({
  lines: [],
  width: 200,
  padding: 0,
  align: "left",
  lineHeightPx: 30,
  letterSpacing: 0,
  ...patch,
});
const line = (text: string, spacing = 0) => ({ text, width: measureWith(spacing)(text) });

describe("chipSpans", () => {
  it("줄마다 변수 글자 자리를 준다", () => {
    const text = "충전기 {{번호}}\n위치: {{위치}}";
    const spans = chipSpans(text, layout({ lines: [line("충전기 {{번호}}"), line("위치: {{위치}}")] }), measureWith(0));
    expect(spans).toEqual([
      { name: "번호", x: 40, y: 0, width: 60, height: 30 },
      { name: "위치", x: 40, y: 30, width: 60, height: 30 },
    ]);
  });

  it("가운데·오른쪽 정렬과 여백을 따른다", () => {
    const l = line("A {{x}}"); // 폭 70
    const base = { lines: [l], width: 110, padding: 5 };
    expect(chipSpans("A {{x}}", layout({ ...base, align: "center" }), measureWith(0))?.[0].x).toBe(5 + 15 + 20);
    expect(chipSpans("A {{x}}", layout({ ...base, align: "right" }), measureWith(0))?.[0]).toMatchObject({
      x: 5 + 30 + 20,
      y: 5,
    });
  });

  it("자간은 앞 글자에 더하고 마지막 글자 뒤 자간은 뺀다", () => {
    const spans = chipSpans("ab{{x}}", layout({ lines: [line("ab{{x}}", 2)], letterSpacing: 2 }), measureWith(2));
    expect(spans?.[0]).toMatchObject({ x: 24, width: 5 * 12 - 2 });
  });

  it("줄바꿈에 걸쳐 쪼개진 변수는 맞출 수 없어 null", () => {
    const text = "번호 {{긴 이름}}";
    const lines = [line("번호 {{긴"), line("이름}}")];
    expect(chipSpans(text, layout({ lines }), measureWith(0))).toBeNull();
  });

  it("공백이 낀 {{ 이름 }}도 이름만 준다", () => {
    expect(chipSpans("{{ 번호 }}", layout({ lines: [line("{{ 번호 }}")] }), measureWith(0))?.[0].name).toBe("번호");
  });
});

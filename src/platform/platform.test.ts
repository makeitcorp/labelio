import { afterEach, describe, expect, it, vi } from "vitest";
import { platform } from ".";
import { memoryPlatform } from "./memory";
import { webPlatform } from "./web";

const sources = import.meta.glob<string>("/src/**/*.{ts,tsx}", {
  query: "?raw",
  import: "default",
  eager: true,
});

describe("경계", () => {
  // 정적 import, 동적 import, 부수 효과만 있는 import, vi.mock까지 본다
  const importOf = (path: string) =>
    new RegExp(`(?:from|import|import\\(|mock\\()\\s*["'\`]${path}`);
  const offenders = (pattern: RegExp, allowed: RegExp) =>
    Object.entries(sources)
      .filter(([file, text]) => !allowed.test(file) && pattern.test(text))
      .map(([file]) => file);

  it("훑는 소스가 실제로 있고, 위반을 찾아낸다", () => {
    expect(sources).toHaveProperty(["/src/App.tsx"]);
    const tauri = importOf("@tauri-apps/");
    expect(offenders(tauri, /^$/)).toContain("/src/platform/tauri.ts");
    for (const q of [`await import("`, `import { x } from '`, `import "`]) {
      expect(tauri.test(`${q}@tauri-apps/api"`)).toBe(true);
    }
  });

  it("@tauri-apps는 src/platform/tauri*.ts에서만 불러온다", () => {
    expect(offenders(importOf("@tauri-apps/"), /^\/src\/platform\/tauri[^/]*\.ts$/)).toEqual([]);
  });

  it("화면은 특정 구현이나 실행 환경 검사를 직접 쓰지 않는다", () => {
    const inside = /^\/src\/platform\//;
    expect(offenders(importOf("(?:@|\\.\\.?)/(?:.*/)?platform/(?:tauri|web)"), inside)).toEqual([]);
    expect(offenders(/\bisTauri\b|__TAURI/, inside)).toEqual([]);
  });
});

describe("web", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("데스크톱 앱이 아니면 브라우저 구현을 고른다", () => {
    expect(platform).toBe(webPlatform);
  });

  it("못 한다고 밝힌 일은 조용히 넘어가지 않고 한국어 오류를 낸다", async () => {
    expect(webPlatform.capabilities.updater).toBe(false);
    await expect(webPlatform.updates.check()).rejects.toThrow("확인할 수 없습니다");
    await expect(webPlatform.pickOutputFile()).rejects.toThrow("브라우저에서는");
  });

  it("글꼴 목록과 버전은 준다", async () => {
    expect((await webPlatform.listFonts()).length).toBeGreaterThan(0);
    expect(await webPlatform.appVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  /** 파일 창에서 이 파일을 고른 것처럼 한다. null이면 취소 */
  const choose = (file: File | null) =>
    vi.stubGlobal("document", {
      createElement: () => {
        const input: Record<string, unknown> = {
          click: () => {
            if (file) input.files = [file];
            (input[file ? "onchange" : "oncancel"] as () => void)();
          },
        };
        return input;
      },
    });

  it("양식을 골라 읽고, 취소하면 null", async () => {
    choose(new File(['{"a":1}'], "a.labelio.json"));
    expect(await webPlatform.openLabelFile()).toEqual({ path: "a.labelio.json", text: '{"a":1}' });
    choose(null);
    expect(await webPlatform.openLabelFile()).toBeNull();
  });

  it.each([
    ["마우스", false, 10],
    ["손가락", true, 5],
  ])("%s 기기에서 표 파일이 한도를 넘으면 읽기 전에 알린다", async (_, coarse, limit) => {
    vi.stubGlobal("window", { matchMedia: () => ({ matches: coarse }) });
    const file = new File([], "표.csv");
    const read = vi.spyOn(file, "arrayBuffer");
    const size = vi.spyOn(file, "size", "get").mockReturnValue(limit * 1024 * 1024);
    choose(file);
    expect(await webPlatform.pickTableFile()).toContain("표.csv");
    size.mockReturnValue(limit * 1024 * 1024 + 1);
    await expect(webPlatform.pickTableFile()).rejects.toThrow(
      `${limit}MB까지 열 수 있습니다. 데스크톱 앱에서는 50MB까지`,
    );
    expect(read).not.toHaveBeenCalled();
  });
});

describe("web 탭 닫기", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("저장하지 않은 변경이 있을 때만 막는다", () => {
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    let dirty = true;
    const confirmClose = vi.fn(async () => true);
    const stop = webPlatform.onCloseRequest({ hasUnsaved: () => dirty, confirmClose });
    const close = () => {
      const e = new Event("beforeunload", { cancelable: true });
      target.dispatchEvent(e);
      return !e.defaultPrevented;
    };
    expect(close()).toBe(false);
    dirty = false;
    expect(close()).toBe(true);
    dirty = true;
    stop();
    expect(close()).toBe(true);
    expect(confirmClose).not.toHaveBeenCalled();
  });
});

describe("memory", () => {
  it("저장한 양식을 다시 열고, 취소하면 아무것도 쓰지 않는다", async () => {
    const p = memoryPlatform();
    expect(await p.saveLabelFileAs("a", "내용")).toBeNull();
    const read = vi.fn(async () => new Uint8Array([1]));
    expect(await p.saveFile({ title: "", suggestedName: "", typeName: "", extension: "", read })).toBe(false);
    expect(read).not.toHaveBeenCalled();
    expect(p.files.size).toBe(0);
    p.nextPath = "a.json";
    await p.saveLabelFileAs("a", "내용");
    expect(await p.openLabelFile()).toEqual({ path: "a.json", text: "내용" });
  });

  it("등록한 프린터로만 인쇄하고 장수를 센다", async () => {
    const p = memoryPlatform();
    const { id } = await p.savePrinter({
      id: "",
      name: "예시",
      language: "zpl",
      transport: { kind: "tcp", host: "192.0.2.10", port: 9100 },
      dpi: 203,
    });
    const pages = [{ pngDataUrl: "", copies: 2 }, { pngDataUrl: "", copies: 3 }];
    const options = { threshold: 128, dither: false };
    expect(await p.printLabels(id, pages, options)).toEqual({ sent: 5 });
    expect(p.printed).toEqual([{ printerId: id, pages }]);
    await expect(p.printLabels("없음", pages, options)).rejects.toThrow("찾을 수 없습니다");
  });
});

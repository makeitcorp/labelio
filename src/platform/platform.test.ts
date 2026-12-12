import { afterEach, describe, expect, it, vi } from "vitest";
import { platform } from ".";
import { memoryPlatform } from "./memory";
import type { Platform } from "./types";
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

/** 못 한다고 밝힌 일은 조용히 넘어가지 않고 오류를 내야 한다 */
const METHODS: [keyof Platform["capabilities"], (p: Platform) => Promise<unknown>][] = [
  ["monoPreview", (p) => p.previewMono("", { threshold: 128, dither: false })],
  ["commandFiles", (p) => p.exportCommands({ printerId: "p" }, [], { threshold: 128, dither: false })],
  ["printers", (p) => p.listDrivers()],
  ["printers", (p) => p.listPrinters()],
  ["printers", (p) => p.printerStatus("p")],
  ["printers", (p) => p.printLabels("p", [], { threshold: 128, dither: false })],
  ["printers", (p) => p.pickOutputFile()],
  ["tableFiles", (p) => p.pickTableFile()],
  ["tableFiles", (p) => p.readTable("a.csv", {})],
  ["updater", (p) => p.updates.check()],
];

describe("web", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("데스크톱 앱이 아니면 브라우저 구현을 고른다", () => {
    expect(platform).toBe(webPlatform);
  });

  it.each(METHODS)("%s: 못 하는 일은 한국어 오류를 낸다", async (capability, call) => {
    expect(webPlatform.capabilities[capability]).toBe(false);
    await expect(call(webPlatform)).rejects.toThrow("브라우저에서는 아직");
  });

  it("글꼴 목록과 버전은 준다", async () => {
    expect((await webPlatform.listFonts()).length).toBeGreaterThan(0);
    expect(await webPlatform.appVersion()).toMatch(/^\d+\.\d+\.\d+$/);
  });

  it("양식을 골라 읽고, 취소하면 null", async () => {
    let choose = (_: Record<string, unknown>) => {};
    vi.stubGlobal("document", {
      createElement: () => {
        const input = { click: () => choose(input) } as Record<string, unknown>;
        return input;
      },
    });
    choose = (input) => {
      input.files = [new File(['{"a":1}'], "a.labelio.json")];
      (input.onchange as () => void)();
    };
    expect(await webPlatform.openLabelFile()).toEqual({ path: "a.labelio.json", text: '{"a":1}' });
    choose = (input) => (input.oncancel as () => void)();
    expect(await webPlatform.openLabelFile()).toBeNull();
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

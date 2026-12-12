// 데스크톱 구현이 부르는 명령의 이름과 인자. src-tauri/src/commands.rs와 맞아야 한다
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import capability from "../../src-tauri/capabilities/default.json";
import commandsRs from "../../src-tauri/src/lib.rs?raw";
import { tauriPlatform as p } from "./tauri";

const invoke = vi.fn<(command: string, args: unknown, options?: unknown) => Promise<unknown>>();

beforeEach(() => {
  invoke.mockReset().mockResolvedValue(null);
  vi.stubGlobal("window", {
    __TAURI_INTERNALS__: { invoke, metadata: { currentWindow: { label: "main" } } },
  });
});
afterEach(() => vi.unstubAllGlobals());

const mono = { threshold: 128, dither: false };
const printer = { id: "p", name: "예시", language: "zpl", transport: { kind: "tcp" }, dpi: 203 };

it.each<[string, unknown, () => Promise<unknown>]>([
  ["preview_mono", { pngDataUrl: "x", options: mono }, () => p.previewMono("x", mono)],
  [
    "export_commands",
    { target: { printerId: "p" }, pages: [], options: mono },
    () => p.exportCommands({ printerId: "p" }, [], mono),
  ],
  ["list_drivers", {}, () => p.listDrivers()],
  ["list_printers", {}, () => p.listPrinters()],
  ["save_printer", { profile: printer }, () => p.savePrinter(printer)],
  ["delete_printer", { id: "p" }, () => p.deletePrinter("p")],
  ["printer_status", { id: "p" }, () => p.printerStatus("p")],
  [
    "print_labels",
    { printerId: "p", pages: [], options: mono },
    () => p.printLabels("p", [], mono),
  ],
  ["pick_output_file", {}, () => p.pickOutputFile()],
  ["pick_table_file", {}, () => p.pickTableFile()],
  ["read_table", { path: "a.csv", options: {} }, () => p.readTable("a.csv", {})],
  ["list_fonts", {}, () => p.listFonts()],
])("%s", async (command, args, call) => {
  await call();
  expect(invoke).toHaveBeenCalledTimes(1);
  expect(invoke.mock.calls[0].slice(0, 2)).toEqual([command, args]);
  expect(commandsRs).toContain(`::${command}`);
});

it("저장 창에서 취소하면 그리지도 쓰지도 않는다", async () => {
  const read = vi.fn(async () => new Uint8Array([1]));
  const request = { title: "PNG 저장", suggestedName: "a.png", typeName: "PNG 그림", extension: "png", read };
  expect(await p.saveFile(request)).toBe(false);
  expect(read).not.toHaveBeenCalled();
  expect(invoke.mock.calls.map(([c]) => c)).toEqual(["plugin:dialog|save"]);

  invoke.mockImplementation(async (c) => (c === "plugin:dialog|save" ? "/tmp/a.png" : null));
  expect(await p.saveFile(request)).toBe(true);
  expect(invoke.mock.lastCall?.[0]).toBe("plugin:fs|write_file");
});

it("다른 이름으로 저장은 지금 경로를 권하고 고른 경로를 돌려준다", async () => {
  invoke.mockImplementation(async (c) => (c === "plugin:dialog|save" ? "/tmp/b.json" : null));
  expect(await p.saveLabelFileAs("/tmp/a.labelio.json", "{}")).toBe("/tmp/b.json");
  expect(invoke.mock.calls[0][1]).toMatchObject({
    options: { title: "라벨 저장", defaultPath: "/tmp/a.labelio.json" },
  });
  expect(invoke.mock.lastCall?.[0]).toBe("plugin:fs|write_text_file");
});

it("창 닫기: 닫아도 될 때만 창을 없앤다", async () => {
  let fire!: (event: unknown) => Promise<void>;
  vi.stubGlobal("window", {
    __TAURI_INTERNALS__: {
      invoke,
      metadata: { currentWindow: { label: "main" } },
      transformCallback: (f: typeof fire) => ((fire = f), 1),
    },
  });
  const guard = { hasUnsaved: vi.fn(() => true), confirmClose: vi.fn(async () => false) };
  p.onCloseRequest(guard);
  const destroyed = () => invoke.mock.calls.some(([c]) => c === "plugin:window|destroy");
  const close = () => fire({ event: "tauri://close-requested", id: 1, payload: null });

  await close();
  expect(destroyed()).toBe(false);
  guard.confirmClose.mockResolvedValueOnce(true);
  await close();
  expect(destroyed()).toBe(true);

  invoke.mockClear();
  guard.confirmClose.mockClear();
  guard.hasUnsaved.mockReturnValue(false);
  await close();
  expect(destroyed()).toBe(true);
  expect(guard.confirmClose).not.toHaveBeenCalled();
  // 듣기 시작하면 이 권한 없이는 창이 닫히지 않는다
  expect(capability.permissions).toContain("core:window:allow-destroy");
});

// 데스크톱 구현이 부르는 명령의 이름과 인자. src-tauri/src/commands.rs와 맞아야 한다
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import capability from "../../src-tauri/capabilities/default.json";
import commandsRs from "../../src-tauri/src/lib.rs?raw";
import { tauriPlatform as p } from "./tauri";

const invoke = vi.fn<(command: string, args: unknown, options?: unknown) => Promise<unknown>>();

/** 값이 있어야 하는 명령의 빈 대답 */
const EMPTY: Record<string, unknown> = {
  list_printers: [],
  list_drivers: { languages: [], transports: [] },
};

beforeEach(() => {
  invoke.mockReset().mockImplementation(async (command) => EMPTY[command] ?? null);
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
  // 님봇인지 보려고 프린터 목록을 먼저 읽는 명령이 있다
  const calls = invoke.mock.calls.filter(([c]) => c === command || c !== "list_printers");
  expect(calls).toHaveLength(1);
  expect(calls[0].slice(0, 2)).toEqual([command, args]);
  expect(commandsRs).toContain(`::${command}`);
});

it("님봇은 블루투스로만 고를 수 있고 다른 언어에는 블루투스가 안 보인다", async () => {
  invoke.mockResolvedValue({
    languages: [{ id: "zpl", name: "ZPL" }],
    transports: [{ id: "tcp" }, { id: "file" }],
  });
  const { languages, transports } = await p.listDrivers();
  expect(transports.map((t) => t.id)).toEqual(["tcp", "file", "ble"]);
  expect(languages.map((l) => [l.id, l.transports])).toEqual([
    ["zpl", ["tcp", "file"]],
    ["niimbot", ["ble"]],
  ]);
  expect(transports[2].fields.map((f) => f.kind)).toEqual(["device"]);
});

it("님봇 프린터는 Rust의 프린터 길을 타지 않는다", async () => {
  const niimbot = { ...printer, language: "niimbot", transport: { kind: "ble", device: "example-id" } };
  invoke.mockImplementation(async (c) => (c === "list_printers" ? [niimbot] : null));
  await p.savePrinter(niimbot);
  expect(invoke.mock.lastCall?.slice(0, 2)).toEqual(["save_niimbot_printer", { profile: niimbot }]);
  await expect(p.exportCommands({ printerId: "p" }, [], mono)).rejects.toThrow("파일로 저장할 수 없습니다");
  await expect(p.exportCommands({ language: "niimbot", dpi: 203 }, [], mono)).rejects.toThrow();
  await expect(p.printLabels("p", [], mono)).rejects.toThrow("인쇄할 라벨이 없습니다");
  const used = invoke.mock.calls.map(([c]) => c);
  expect(used).not.toContain("save_printer");
  expect(used).not.toContain("export_commands");
  expect(used).not.toContain("print_labels");
  for (const command of ["save_niimbot_printer", "mono_bits", "ble_scan", "ble_connect", "ble_write", "ble_disconnect"]) {
    expect(commandsRs).toContain(`::${command}`);
  }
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

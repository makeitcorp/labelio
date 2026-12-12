// 테스트용 구현. 파일과 프린터를 메모리에만 두고, 무엇을 시켰는지 남긴다
import type { PrinterProfile, PrintPage, TableRead } from "@/ipc/commands";
import type { CloseGuard, Platform } from "./types";

export interface MemoryPlatform extends Platform {
  /** path -> 내용. 양식은 글자, 나머지는 바이트 */
  files: Map<string, string | Uint8Array>;
  tables: Map<string, TableRead>;
  printers: PrinterProfile[];
  printed: { printerId: string; pages: PrintPage[] }[];
  /** 다음 파일 창에서 고를 경로. null이면 취소 */
  nextPath: string | null;
  title: string;
  /** 사용자가 창을 닫는 것. 닫혔으면 true */
  requestClose: () => Promise<boolean>;
}

export function memoryPlatform(overrides: Partial<Platform> = {}): MemoryPlatform {
  const find = (id: string) => {
    const printer = p.printers.find((x) => x.id === id);
    if (!printer) throw new Error("등록된 프린터를 찾을 수 없습니다");
    return printer;
  };
  let guard: CloseGuard | null = null;
  const p: MemoryPlatform = {
    files: new Map(),
    tables: new Map(),
    printers: [],
    printed: [],
    nextPath: null,
    title: "",
    requestClose: async () => !guard?.hasUnsaved() || guard.confirmClose(),

    capabilities: {
      monoPreview: true,
      printers: true,
      commandFiles: true,
      tableFiles: true,
      systemFonts: true,
      updater: true,
      nativeFileDialogs: true,
    },
    setTitle: (title) => {
      p.title = title;
    },
    onCloseRequest: (next) => {
      guard = next;
      return () => {
        if (guard === next) guard = null;
      };
    },
    appVersion: async () => "0.0.0",

    openLabelFile: async () => {
      if (p.nextPath === null) return null;
      const text = p.files.get(p.nextPath);
      if (typeof text !== "string") throw new Error("파일을 찾을 수 없습니다");
      return { path: p.nextPath, text };
    },
    saveLabelFile: async (path, text) => void p.files.set(path, text),
    saveLabelFileAs: async (_suggested, text) => {
      if (p.nextPath !== null) p.files.set(p.nextPath, text);
      return p.nextPath;
    },
    saveFile: async ({ read }) => {
      if (p.nextPath === null) return false;
      p.files.set(p.nextPath, await read());
      return true;
    },

    listFonts: async () => ["Arial"],
    previewMono: async (pngDataUrl) => ({ width: 8, height: 8, pngDataUrl, blackRatio: 0 }),
    exportCommands: async () => ({ base64: "", extension: "bin" }),

    listDrivers: async () => ({ languages: [], transports: [] }),
    listPrinters: async () => [...p.printers],
    savePrinter: async (profile) => {
      const saved = { ...profile, id: profile.id || `printer-${p.printers.length + 1}` };
      p.printers = [...p.printers.filter((x) => x.id !== saved.id), saved];
      return saved;
    },
    deletePrinter: async (id) => {
      p.printers = p.printers.filter((x) => x.id !== id);
    },
    printerStatus: async (id) => {
      find(id);
      return {
        online: true,
        ready: true,
        paused: false,
        paperOut: false,
        ribbonOut: false,
        headOpen: false,
        labelWidthDots: null,
        labelLengthDots: null,
        message: "준비됨",
      };
    },
    printLabels: async (printerId, pages) => {
      find(printerId);
      p.printed.push({ printerId, pages });
      return { sent: pages.reduce((n, page) => n + page.copies, 0) };
    },
    pickOutputFile: async () => p.nextPath,

    pickTableFile: async () => p.nextPath,
    readTable: async (path) => {
      const table = p.tables.get(path);
      if (!table) throw new Error("파일을 찾을 수 없습니다");
      return table;
    },

    updates: { check: async () => null, relaunch: async () => {} },
    ...overrides,
  };
  return p;
}

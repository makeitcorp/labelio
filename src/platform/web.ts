// 브라우저 구현의 뼈대. 편집과 양식·PNG 저장만 된다.
// 1비트 변환과 명령 만들기는 TS로 다시 짜지 않는다. Rust 코드를 WASM으로 붙일 자리다
import { version } from "../../package.json";
import type { Platform } from "./types";

/** 여러 운영체제에 흔히 있는 이름. 실제로 깔려 있는지는 브라우저가 알려 주지 않는다 */
const FONTS = [
  "Apple SD Gothic Neo",
  "Arial",
  "Courier New",
  "Georgia",
  "Malgun Gothic",
  "Noto Sans KR",
  "Times New Roman",
  "Verdana",
];

const unsupported = (what: string) => async (): Promise<never> => {
  throw new Error(`브라우저에서는 아직 ${what} 수 없습니다. 데스크톱 앱을 써 주세요.`);
};
const noPrinters = unsupported("프린터를 쓸");
const noTables = unsupported("표 파일을 열");
const noUpdates = unsupported("앱을 업데이트할");

function pickFile(accept: string): Promise<File | null> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] ?? null);
    input.oncancel = () => resolve(null);
    input.click();
  });
}

function download(name: string, data: BlobPart, type: string) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  // 문서에 붙어 있지 않으면 누르기를 무시하는 브라우저가 있다
  document.body.append(a);
  a.click();
  a.remove();
  // 바로 지우면 내려받기가 시작되기 전에 주소가 사라질 수 있다
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const downloadLabel = (name: string, text: string) => download(name, text, "application/json");

export const webPlatform: Platform = {
  capabilities: {
    monoPreview: false,
    printers: false,
    commandFiles: false,
    tableFiles: false,
    systemFonts: false,
    updater: false,
    nativeFileDialogs: false,
  },

  setTitle: (title) => {
    document.title = title;
  },
  onCloseRequest: ({ hasUnsaved }) => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (hasUnsaved()) e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  },
  appVersion: async () => version,

  openLabelFile: async () => {
    const file = await pickFile(".json,application/json");
    return file ? { path: file.name, text: await file.text() } : null;
  },
  saveLabelFile: async (path, text) => downloadLabel(path, text),
  saveLabelFileAs: async (suggested, text) => {
    downloadLabel(suggested, text);
    return suggested;
  },
  saveFile: async ({ suggestedName, read }) => {
    const bytes = await read();
    download(suggestedName, bytes as Uint8Array<ArrayBuffer>, "application/octet-stream");
    return true;
  },

  listFonts: async () => FONTS,

  previewMono: unsupported("인쇄와 같은 흑백 그림을 만들"),
  exportCommands: unsupported("프린터 명령을 만들"),

  listDrivers: noPrinters,
  listPrinters: noPrinters,
  savePrinter: noPrinters,
  deletePrinter: noPrinters,
  printerStatus: noPrinters,
  printLabels: noPrinters,
  pickOutputFile: noPrinters,

  pickTableFile: noTables,
  readTable: noTables,

  updates: { check: noUpdates, relaunch: noUpdates },
};

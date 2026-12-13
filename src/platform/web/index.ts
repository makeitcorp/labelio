// 브라우저 구현. 흑백 변환, 명령, 표 읽기는 Rust core(wasm)가, 프린터 연결은 브라우저의 장치 API가 한다
import { version } from "../../../package.json";
import type { Platform } from "../types";
import { browserApis } from "./device-types";
import { download, pickFile } from "./files";
import { canWorkOffline, startOffline, webUpdates } from "./offline";
import { webPrinters } from "./printers";
import { loadWasm } from "./wasm";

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

const downloadLabel = (name: string, text: string) => download(name, [text], "application/json");

/** 「저장하지 않고 다시 시작」을 이미 골랐으면 브라우저가 또 묻지 않게 한다 */
let reloading = false;

/** 표를 읽을 때 메모리가 파일 크기의 열 배 넘게 들어, 태블릿과 휴대폰에서는 더 작게 받는다 */
const tableLimitMb = () => (window.matchMedia("(pointer: coarse)").matches ? 5 : 10);

/** 고른 표 파일. 설정을 바꿔 다시 읽을 수 있게 들고 있는다. 이름이 같은 파일이 있어 번호를 붙인다 */
const tables = new Map<string, File>();

startOffline();

export const webPlatform: Platform = {
  capabilities: {
    monoPreview: true,
    printers: true,
    commandFiles: true,
    tableFiles: true,
    systemFonts: false,
    updater: canWorkOffline,
    nativeFileDialogs: false,
  },

  setTitle: (title) => {
    document.title = title;
  },
  onCloseRequest: ({ hasUnsaved }) => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!reloading && hasUnsaved()) e.preventDefault();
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
    download(suggestedName, [(await read()) as Uint8Array<ArrayBuffer>]);
    return true;
  },

  listFonts: async () => FONTS,

  previewMono: async (pngDataUrl, options) => (await loadWasm()).previewMono(pngDataUrl, options),

  ...webPrinters({
    wasm: loadWasm,
    apis: browserApis(),
    storage: () => localStorage,
    printNiimbot: async (job) => (await import("./niimbot")).printNiimbot(job),
    readNiimbotRoll: async (kind, device) => (await import("./niimbot")).readNiimbotRoll(kind, device),
  }),
  pickOutputFile: async () => {
    throw new Error("브라우저에서는 저장할 파일을 미리 정할 수 없습니다.");
  },

  pickTableFile: async () => {
    // 파일 창은 누른 직후에만 열리므로 wasm을 기다리지 않고 확장자를 적어 둔다
    const file = await pickFile(".csv,.tsv,.txt,.xlsx,.xlsm,.xlsb,.xls,.ods");
    if (!file) return null;
    const limit = tableLimitMb();
    if (file.size > limit * 1024 * 1024) {
      throw new Error(
        `파일이 너무 큽니다. 이 브라우저에서는 ${limit}MB까지 열 수 있습니다. 데스크톱 앱에서는 50MB까지 됩니다.`,
      );
    }
    const path = `${tables.size + 1}/${file.name}`;
    tables.set(path, file);
    return path;
  },
  readTable: async (path, options) => {
    const file = tables.get(path);
    if (!file) throw new Error("파일을 다시 열어 주세요.");
    const { readTable } = await loadWasm();
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { ...readTable(bytes, file.name, options), path };
  },

  updates: webUpdates(() => {
    reloading = true;
  }),
};

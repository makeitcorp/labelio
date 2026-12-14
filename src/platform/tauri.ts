// 데스크톱 앱(Tauri) 구현. @tauri-apps는 이 파일(src/platform/tauri*.ts)에서만 쓴다.
// 명령 이름과 인자는 src-tauri/src/commands.rs와 같이 바꾼다. 인자의 camelCase는 Tauri가 바꿔 준다
import { getVersion } from "@tauri-apps/api/app";
import { invoke } from "@tauri-apps/api/core";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { open, save } from "@tauri-apps/plugin-dialog";
import { readTextFile, writeFile, writeTextFile } from "@tauri-apps/plugin-fs";
import type { PrinterProfile } from "@/ipc/commands";
import { scanBle } from "./tauri-ble";
import { NIIMBOT_ID, niimbotForget, niimbotPrint, niimbotStatus, withNiimbot } from "./tauri-niimbot";
import type { Platform, UpdateApi } from "./types";

const LABEL_FILTERS = [{ name: "라벨리오 라벨", extensions: ["json"] }];
const CHECK_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

const updates: UpdateApi = {
  check: async () => {
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check({ timeout: CHECK_TIMEOUT_MS });
    if (!update) return null;
    return {
      version: update.version,
      notes: update.body ?? "",
      download: (onProgress) => {
        let received = 0;
        let total: number | null = null;
        return update.download(
          (e) => {
            if (e.event === "Started") total = e.data.contentLength ?? null;
            else if (e.event === "Progress") received += e.data.chunkLength;
            onProgress(received, total);
          },
          { timeout: DOWNLOAD_TIMEOUT_MS },
        );
      },
      install: () => update.install(),
      close: () => update.close(),
    };
  },
  relaunch: async () => {
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  },
};

const listPrinters = () => invoke<PrinterProfile[]>("list_printers");
/** 님봇이면 그 프로필. 님봇은 Rust의 프린터 길을 타지 않고 화면이 직접 이야기한다 */
const niimbotProfile = async (id: string) =>
  (await listPrinters()).find((p) => p.id === id && p.language === NIIMBOT_ID);

export const tauriPlatform: Platform = {
  capabilities: {
    monoPreview: true,
    printers: true,
    commandFiles: true,
    tableFiles: true,
    systemFonts: true,
    updater: true,
    nativeFileDialogs: true,
  },

  setTitle: (title) => void getCurrentWindow().setTitle(title).catch(() => {}),
  // 듣는 동안에는 이 처리기가 창을 닫는다. core:window:allow-destroy 권한이 없으면 닫히지 않는다
  onCloseRequest: ({ hasUnsaved, confirmClose }) => {
    const unlisten = getCurrentWindow().onCloseRequested(async (event) => {
      if (hasUnsaved() && !(await confirmClose())) event.preventDefault();
    });
    unlisten.catch((e) => console.warn("창 닫기를 가로채지 못했습니다", e));
    return () => void unlisten.then((stop) => stop()).catch(() => {});
  },
  appVersion: () => getVersion(),

  openLabelFile: async () => {
    const path = await open({ title: "라벨 열기", multiple: false, filters: LABEL_FILTERS });
    return path ? { path, text: await readTextFile(path) } : null;
  },
  saveLabelFile: (path, text) => writeTextFile(path, text),
  saveLabelFileAs: async (suggested, text) => {
    const path = await save({
      title: "라벨 저장",
      filters: LABEL_FILTERS,
      defaultPath: suggested,
    });
    if (path) await writeTextFile(path, text);
    return path;
  },
  saveFile: async ({ title, suggestedName, typeName, extension, read }) => {
    const path = await save({
      title,
      defaultPath: suggestedName,
      filters: [{ name: typeName, extensions: [extension] }],
    });
    if (!path) return false;
    await writeFile(path, await read());
    return true;
  },

  listFonts: () => invoke("list_fonts"),

  previewMono: (pngDataUrl, options) => invoke("preview_mono", { pngDataUrl, options }),
  exportCommands: async (target, pages, options) => {
    const language = "printerId" in target ? (await niimbotProfile(target.printerId))?.language : target.language;
    if (language === NIIMBOT_ID) throw new Error("님봇의 명령은 파일로 저장할 수 없습니다.");
    return invoke("export_commands", { target, pages, options });
  },

  listDrivers: async () => withNiimbot(await invoke("list_drivers")),
  listPrinters,
  savePrinter: async (profile) => {
    if (profile.language !== NIIMBOT_ID) return invoke("save_printer", { profile });
    // 기기를 바꿨을 수 있으니 붙여 둔 연결은 놓는다
    await niimbotForget();
    return invoke("save_niimbot_printer", { profile });
  },
  deletePrinter: async (id) => {
    if (await niimbotProfile(id)) await niimbotForget();
    await invoke("delete_printer", { id });
  },
  printerStatus: async (id) => {
    const profile = await niimbotProfile(id);
    return profile ? niimbotStatus(profile) : invoke("printer_status", { id });
  },
  printLabels: async (printerId, pages, options) => {
    const profile = await niimbotProfile(printerId);
    return profile
      ? niimbotPrint(profile, pages, options)
      : invoke("print_labels", { printerId, pages, options });
  },
  pickOutputFile: () => invoke("pick_output_file"),
  findDevices: () => scanBle(),
  findNetworkPrinters: () => invoke("find_printers"),

  pickTableFile: () => invoke("pick_table_file"),
  readTable: (path, options) => invoke("read_table", { path, options }),

  updates,
};

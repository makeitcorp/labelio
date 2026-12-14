// 화면이 실행 환경(데스크톱, 브라우저)에 기대는 일을 전부 모은 자리.
// 새 환경은 Platform을 구현하고 index.ts에 더한다. 방법은 docs/platforms.ko.md
import type {
  DriverList,
  ExportedCommands,
  ExportTarget,
  FoundPrinter,
  MonoPreview,
  PrinterProfile,
  PrinterStatus,
  PrintPage,
  PrintResult,
  TableRead,
  TableReadOptions,
} from "@/ipc/commands";
import type { MonoOptions } from "@/model/types";

/** 할 수 있는 일. false인 일의 메서드를 부르면 한국어 오류를 던진다. 화면은 이것만 보고 숨긴다 */
export interface PlatformCapabilities {
  /** 인쇄와 같은 1비트 변환 */
  monoPreview: boolean;
  /** 프린터 등록, 상태, 인쇄 */
  printers: boolean;
  /** 프린터 명령을 파일로 저장 */
  commandFiles: boolean;
  /** CSV·엑셀 파일 읽기. 붙여넣기와 직접 입력은 환경과 상관없이 된다 */
  tableFiles: boolean;
  /** 컴퓨터에 깔린 글꼴 목록. false면 listFonts는 고정된 기본 목록을 준다 */
  systemFonts: boolean;
  /** 앱이 스스로 새 버전을 설치 */
  updater: boolean;
  /** 저장 위치를 고르고 같은 파일에 다시 쓸 수 있음. false면 저장할 때마다 새로 내려받는다 */
  nativeFileDialogs: boolean;
}

export interface OpenedLabel {
  /** 같은 파일에 다시 저장할 때 쓰는 이름표. 경로가 없는 환경에서는 파일 이름 */
  path: string;
  text: string;
}

export interface SaveFileRequest {
  /** 저장 창의 제목 */
  title: string;
  suggestedName: string;
  typeName: string;
  /** 점 없는 확장자 */
  extension: string;
  /** 저장 위치를 정한 뒤에 불린다. 취소하면 불리지 않는다 */
  read: () => Promise<Uint8Array>;
}

export interface FoundUpdate {
  version: string;
  notes: string;
  /** total은 서버가 크기를 알려 주지 않으면 null */
  download: (onProgress: (received: number, total: number | null) => void) => Promise<void>;
  /** Windows에서는 설치 프로그램이 뜨면서 앱이 바로 꺼진다 */
  install: () => Promise<void>;
  close: () => Promise<void>;
}

export interface UpdateApi {
  /** 새 버전이 없으면 null */
  check: () => Promise<FoundUpdate | null>;
  relaunch: () => Promise<void>;
}

export interface CloseGuard {
  /** 바로 답한다. 브라우저는 닫기 직전에 기다려 주지 않는다 */
  hasUnsaved: () => boolean;
  /** 사용자에게 묻고, 닫아도 되면 true */
  confirmClose: () => Promise<boolean>;
}

export interface Platform {
  readonly capabilities: PlatformCapabilities;

  /** 창이나 탭의 제목. 실패해도 던지지 않는다 */
  setTitle(title: string): void;
  /**
   * 창이나 탭을 닫으려 할 때 guard에 묻는다. 돌려준 함수를 부르면 그만 묻는다.
   * 브라우저는 confirmClose 대신 자기 확인창을 띄운다
   */
  onCloseRequest(guard: CloseGuard): () => void;
  /** 알 수 없으면 null */
  appVersion(): Promise<string | null>;

  /** 양식 파일을 골라 읽는다. 취소하면 null */
  openLabelFile(): Promise<OpenedLabel | null>;
  /** openLabelFile이나 saveLabelFileAs가 준 path에 묻지 않고 덮어쓴다 */
  saveLabelFile(path: string, text: string): Promise<void>;
  /** 저장할 곳을 묻고 쓴다. suggested는 이름이나 path. 취소하면 null */
  saveLabelFileAs(suggested: string, text: string): Promise<string | null>;
  /** 그림이나 명령 파일 저장. 취소하면 false */
  saveFile(request: SaveFileRequest): Promise<boolean>;

  listFonts(): Promise<string[]>;

  /** 캔버스가 내보낸 PNG(data URL)를 1비트로 바꾼 미리보기 */
  previewMono(pngDataUrl: string, options: MonoOptions): Promise<MonoPreview>;
  /** 인쇄할 때와 같은 명령을 파일로 저장할 수 있게 돌려준다 */
  exportCommands(
    target: ExportTarget,
    pages: PrintPage[],
    options: MonoOptions,
  ): Promise<ExportedCommands>;

  /** 쓸 수 있는 프린터 언어와 연결 방식 */
  listDrivers(): Promise<DriverList>;
  listPrinters(): Promise<PrinterProfile[]>;
  savePrinter(profile: PrinterProfile): Promise<PrinterProfile>;
  deletePrinter(id: string): Promise<void>;
  /** 상태를 물을 수 없는 조합이면 오류를 던진다 */
  /** ask는 사용자가 눌렀을 때만 켠다. 브라우저가 기기 선택 창을 띄울 수 있다 */
  printerStatus(id: string, ask?: boolean): Promise<PrinterStatus>;
  /** pages 순서대로 인쇄한다. 장마다 copies번씩 */
  printLabels(printerId: string, pages: PrintPage[], options: MonoOptions): Promise<PrintResult>;
  /** 프린터 칸 종류가 "file"일 때의 「찾아보기」. 취소하면 null */
  pickOutputFile(): Promise<string | null>;
  /** 주변의 블루투스 프린터. 기기를 직접 찾아 고르는 환경(데스크톱)에만 있다 */
  findDevices?(): Promise<{ id: string; name: string }[]>;

  /** 네트워크의 프린터. 이 컴퓨터가 직접 찾을 수 있는 환경(데스크톱)에만 있다 */
  findNetworkPrinters?(): Promise<FoundPrinter[]>;

  /** 표 파일을 고른다. 고른 경로만 readTable로 읽을 수 있다. 취소하면 null */
  pickTableFile(): Promise<string | null>;
  readTable(path: string, options: TableReadOptions): Promise<TableRead>;

  readonly updates: UpdateApi;
}

// 화면 -> Rust 명령 계약. Rust 쪽 구현은 src-tauri/src/ 에 있다.
// 이름과 인자·결과 모양을 바꾸려면 양쪽을 같이 바꾼다.
// 인자 이름: 화면은 camelCase, Rust 함수 인자는 snake_case (Tauri가 바꿔 준다).
// 구조체 필드는 Rust에서 #[serde(rename_all = "camelCase")]로 맞춘다.
import { invoke } from "@tauri-apps/api/core";
import type { MonoOptions } from "../model/types";

export interface MonoPreview {
  width: number;
  height: number;
  /** 흑백 2색 PNG의 data URL (`data:image/png;base64,...`) */
  pngDataUrl: string;
  /** 검은 도트 비율 0~1 */
  blackRatio: number;
}

export type PrinterDriver = "zpl_tcp";

export interface PrinterProfile {
  /** 새로 만들 때는 빈 문자열. 저장하면 Rust가 채워 준다 */
  id: string;
  name: string;
  driver: PrinterDriver;
  host: string;
  port: number;
  dpi: number;
}

export interface PrinterStatus {
  /** 프린터가 응답했는지 */
  online: boolean;
  /** 지금 바로 인쇄할 수 있는지 (응답함 + 일시정지·용지·리본 문제 없음) */
  ready: boolean;
  paused: boolean;
  paperOut: boolean;
  ribbonOut: boolean;
  headOpen: boolean;
  /** 프린터에 설정된 라벨 크기 (도트). 못 읽으면 null */
  labelWidthDots: number | null;
  labelLengthDots: number | null;
  /** 사람이 읽을 한 줄 요약 */
  message: string;
}

export interface PrintResult {
  /** 보낸 라벨 장수 (pages x copies) */
  sent: number;
}

/** 캔버스가 내보낸 PNG(data URL)를 1비트로 바꾼 미리보기 */
export const previewMono = (pngDataUrl: string, options: MonoOptions) =>
  invoke<MonoPreview>("preview_mono", { pngDataUrl, options });

/** 같은 변환을 거친 ZPL 문자열 (`^XA ... ^GFA ... ^XZ`) */
export const exportZpl = (pngDataUrl: string, options: MonoOptions) =>
  invoke<string>("export_zpl", { pngDataUrl, options });

export const listPrinters = () => invoke<PrinterProfile[]>("list_printers");

export const savePrinter = (profile: PrinterProfile) =>
  invoke<PrinterProfile>("save_printer", { profile });

export const deletePrinter = (id: string) => invoke<void>("delete_printer", { id });

export const printerStatus = (id: string) =>
  invoke<PrinterStatus>("printer_status", { id });

export interface PrintPage {
  /** 이 장의 PNG data URL */
  pngDataUrl: string;
  /** 이 장을 몇 번 찍을지 (1~999) */
  copies: number;
}

/** pages 순서대로 인쇄한다. 장마다 copies번씩 */
export const printLabels = (printerId: string, pages: PrintPage[], options: MonoOptions) =>
  invoke<PrintResult>("print_labels", { printerId, pages, options });

export type TableEncoding = "utf-8" | "euc-kr" | "utf-16le" | "utf-16be";
export type TableDelimiter = "," | "\t" | ";" | "|";

export interface TableReadOptions {
  /** 엑셀 시트 이름. 없으면 첫 시트 */
  sheet?: string;
  /** 없으면 자동 (BOM -> UTF-8 -> CP949 순서) */
  encoding?: TableEncoding;
  /** 없으면 자동 */
  delimiter?: TableDelimiter;
  /** 첫 줄이 머리글인지. 없으면 true */
  headerRow?: boolean;
  /** 머리글 앞에서 건너뛸 줄 수. 없으면 0 */
  skipRows?: number;
}

export interface TableRead {
  path: string;
  fileName: string;
  kind: "csv" | "excel";
  /** 엑셀의 시트 이름들. CSV면 빈 배열 */
  sheets: string[];
  /** 실제로 읽은 설정 */
  sheet: string | null;
  encoding: TableEncoding | null;
  delimiter: TableDelimiter | null;
  headerRow: boolean;
  skipRows: number;
  /** 열 이름. 빈 이름·중복 이름은 "열 3"처럼 구분해서 돌려준다 */
  columns: string[];
  /** 전부 문자열. 모든 행의 칸 수는 columns와 같다 */
  rows: string[][];
  /** 파일의 전체 행 수 (rows가 잘렸으면 이보다 작다) */
  totalRows: number;
  truncated: boolean;
  /** 사용자에게 보여 줄 주의 사항 (앞자리 0이 사라졌을 수 있음 등) */
  warnings: string[];
}

/** Rust가 파일 선택창을 연다. 고른 경로만 readTable로 읽을 수 있다. 취소하면 null */
export const pickTableFile = () => invoke<string | null>("pick_table_file");

/** pickTableFile로 고른 경로가 아니면 오류 */
export const readTable = (path: string, options: TableReadOptions) =>
  invoke<TableRead>("read_table", { path, options });

/** 이 컴퓨터에 깔린 글꼴 이름 (정렬됨, 중복 없음) */
export const listFonts = () => invoke<string[]>("list_fonts");

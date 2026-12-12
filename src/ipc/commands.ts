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

/** pages: 라벨 한 장마다 PNG data URL 하나. 각 장을 copies번씩 인쇄 */
export const printLabels = (
  printerId: string,
  pages: string[],
  options: MonoOptions,
  copies: number,
) => invoke<PrintResult>("print_labels", { printerId, pages, options, copies });

/** 이 컴퓨터에 깔린 글꼴 이름 (정렬됨, 중복 없음) */
export const listFonts = () => invoke<string[]>("list_fonts");

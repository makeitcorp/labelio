/* tslint:disable */
/* eslint-disable */

import type {
    FieldValues,
    LanguageInfo,
    MediaOptions,
    MonoPreview,
    PrinterStatus,
    PrintPage,
    TableRead,
    TableReadOptions,
} from "../../ipc/commands";
import type { MonoOptions } from "../../model/types";

export interface LanguageSettings {
    language: string;
    dpi: number;
    media?: MediaOptions | null;
    options?: FieldValues | null;
}

export interface MonoBits {
    width: number;
    height: number;
    /** 검정 = 1, 왼쪽 도트가 높은 비트. 줄마다 새 바이트에서 시작하고 남는 비트는 0 */
    data: Uint8Array<ArrayBuffer>;
}

export interface EncodedPages {
    /** 실제로 보내는 장마다 하나. 이어 붙이면 명령 파일이 된다 */
    chunks: Uint8Array<ArrayBuffer>[];
    /** 점 없는 확장자 */
    extension: string;
    /** 라벨 장수 */
    sent: number;
}

/** write를 보내고(비었으면 생략) timeoutMs까지 기다린 결과로 next를 다시 부른다. status가 있으면 끝 */
export type StatusStep =
| { write: Uint8Array<ArrayBuffer>; timeoutMs: number; status: null }
| { write: Uint8Array<ArrayBuffer>; timeoutMs: null; status: PrinterStatus };



/**
 * 상태를 묻는 한 번의 대화
 */
export class StatusSession {
    private constructor();
    free(): void;
    [Symbol.dispose](): void;
    /**
     * 첫 호출은 인자 없이. 그다음부터는 받은 바이트를 넘긴다.
     * 빈 배열은 상대가 닫은 것, null은 시간 초과다
     */
    next(received?: Uint8Array | null, elapsedMs?: number): StatusStep;
}

/**
 * 프린터를 저장하기 전에 검사하고 빈 칸을 정리한다
 */
export function checkLanguage(settings: LanguageSettings): LanguageSettings;

/**
 * 인쇄할 명령. 장수 검사와 1비트 변환까지 데스크톱과 같다
 */
export function encode(settings: LanguageSettings, pages: PrintPage[], options: MonoOptions): EncodedPages;

export function listLanguages(): LanguageInfo[];

/**
 * 1비트 그림 그대로. 이 크레이트에 없는 프린터 언어(님봇)가 쓴다
 */
export function monoBits(png_data_url: string, options: MonoOptions): MonoBits;

/**
 * 캔버스가 내보낸 PNG를 인쇄와 같은 1비트로 바꾼 미리보기
 */
export function previewMono(png_data_url: string, options: MonoOptions): MonoPreview;

/**
 * 사용자가 고른 표 파일을 읽는다
 */
export function readTable(bytes: Uint8Array | number[], fileName: string, options: TableReadOptions): Omit<TableRead, "path">;

export function startStatus(language: string): StatusSession;

/**
 * 읽을 수 있는 표 파일의 확장자 (점 없음)
 */
export function tableExtensions(): string[];

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly __wbg_statussession_free: (a: number, b: number) => void;
    readonly checkLanguage: (a: any) => [number, number, number];
    readonly encode: (a: any, b: any, c: any) => [number, number, number];
    readonly listLanguages: () => [number, number, number];
    readonly monoBits: (a: number, b: number, c: any) => [number, number, number];
    readonly previewMono: (a: number, b: number, c: any) => [number, number, number];
    readonly readTable: (a: number, b: number, c: number, d: number, e: any) => [number, number, number];
    readonly startStatus: (a: number, b: number) => [number, number, number];
    readonly statussession_next: (a: number, b: any, c: any) => [number, number, number];
    readonly tableExtensions: () => [number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_exn_store: (a: number) => void;
    readonly __externref_table_alloc: () => number;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_dealloc: (a: number) => void;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;

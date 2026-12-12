// jsbarcode는 막대 배열(0/1)을 얻는 데만 쓴다. 그 렌더러로 그리면 막대 폭이 소수가 되어 흐려진다.
import JsBarcode from "jsbarcode";
import type { BarcodeElement, BarcodeFormat } from "../model/types";
import { darkSpans, type Span } from "./qr";

type Source = Pick<BarcodeElement, "value" | "format">;

export interface BarcodeCode {
  /** 첫 막대부터 마지막 막대까지의 칸 수. 양옆 여백은 넣지 않는다 */
  modules: number;
  bars: Span[];
  /** 막대에 실제로 들어간 값. 자동으로 붙은 검사 숫자까지 포함한다 */
  text: string;
}

interface Encoding {
  data: string;
  text?: string;
}

/** 그릴 수 없을 때 자리만 잡아 줄 칸 수 (EAN-13과 같다) */
const FALLBACK_MODULES = 95;
const CACHE_LIMIT = 2000;
const cache = new Map<string, BarcodeCode | null>();

function encode({ value, format }: Source): BarcodeCode | null {
  // jsbarcode는 È 같은 일부 글자를 CODE128 제어 부호로 여겨 다른 값으로 만든다
  // eslint-disable-next-line no-control-regex
  if (format === "CODE128" && !/^[\x00-\x7f]*$/.test(value)) return null;
  const target: { encodings?: Encoding[] } = {};
  let valid = false;
  try {
    // flat: EAN·UPC를 조각내지 않고 막대 한 줄로 받는다
    const options = { format, flat: true, valid: (ok: boolean) => (valid = ok) };
    JsBarcode(target, value, options);
  } catch {
    return null;
  }
  if (!valid || !target.encodings) return null;
  // CODE39는 끝에 글자 사이 빈칸이 붙어 나온다
  const data = target.encodings.map((e) => e.data).join("").replace(/^0+|0+$/g, "");
  return {
    modules: data.length,
    bars: darkSpans(data.length, (i) => data[i] === "1"),
    text: target.encodings.map((e) => e.text ?? "").join(""),
  };
}

/** 비었거나 형식에 안 맞으면 null */
export function barcodeCode(el: Source): BarcodeCode | null {
  if (!el.value.trim()) return null;
  const key = `${el.format}:${el.value}`;
  const cached = cache.get(key);
  if (cached !== undefined) return cached;
  const result = encode(el);
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value!);
  cache.set(key, result);
  return result;
}

export const barcodeModules = (el: Source): number =>
  barcodeCode(el)?.modules ?? FALLBACK_MODULES;

const RULES: Record<BarcodeFormat, string> = {
  CODE128: "CODE128은 영문, 숫자, 기호만 넣을 수 있습니다",
  EAN13: "EAN-13은 숫자 12자리나 검사 숫자가 맞는 13자리여야 합니다",
  EAN8: "EAN-8은 숫자 7자리나 검사 숫자가 맞는 8자리여야 합니다",
  UPC: "UPC는 숫자 11자리나 검사 숫자가 맞는 12자리여야 합니다",
  CODE39: "CODE39는 영문 대문자, 숫자, - . $ / + % 와 빈칸만 넣을 수 있습니다",
  ITF: "ITF는 짝수 자리 숫자여야 합니다",
};

export interface BarcodeProblem {
  /** 아직 값을 채우지 않은 변수 때문이면 true */
  pending: boolean;
  message: string;
}

/** 막대로 만들 수 없는 이유. 빈 값은 그리지 않을 뿐 문제로 보지 않는다 */
export function barcodeProblem(el: Source): BarcodeProblem | null {
  if (!el.value.trim() || barcodeCode(el)) return null;
  return /\{\{[^{}]+\}\}/.test(el.value)
    ? { pending: true, message: "바코드에 변수 값이 아직 채워지지 않았습니다" }
    : { pending: false, message: RULES[el.format] };
}

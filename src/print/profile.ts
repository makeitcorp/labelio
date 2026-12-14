// 프린터 프로필과 폼 사이의 변환. 어떤 칸이 있는지는 등록부(DriverList)가 정한다
import type {
  Capabilities,
  DriverList,
  ExportTarget,
  FieldDef,
  FieldValues,
  FoundPrinter,
  LanguageInfo,
  MediaKind,
  MediaOptions,
  PrinterProfile,
  TransportInfo,
} from "@/ipc/commands";
import { mmToDots } from "@/model/units";

export const MEDIA_LABELS: Record<MediaKind, string> = {
  gap: "간격 있는 라벨",
  mark: "검은 표시 있는 용지",
  continuous: "이어진 용지",
};

export const findLanguage = (drivers: DriverList | null, id: string): LanguageInfo | undefined =>
  drivers?.languages.find((l) => l.id === id);

export const findTransport = (drivers: DriverList | null, id: string): TransportInfo | undefined =>
  drivers?.transports.find((t) => t.id === id);

/** 언어가 연결을 가리면 그 안에서만 고르게 한다 */
export const transportsFor = (drivers: DriverList, language: LanguageInfo | undefined) =>
  language?.transports
    ? drivers.transports.filter((t) => language.transports!.includes(t.id))
    : drivers.transports;

export const languageLabel = (l: LanguageInfo) =>
  l.capabilities.experimental ? `${l.name} (실물 시험 전)` : l.name;

export function canAskStatus(drivers: DriverList | null, p: PrinterProfile): boolean {
  return (
    findLanguage(drivers, p.language)?.capabilities.status === true &&
    findTransport(drivers, p.transport.kind)?.bidirectional === true
  );
}

/** 프린터로 보내지 않고 정해 둔 파일에 쓰는지, 새로 내려받는지 */
export function fileOutput(drivers: DriverList | null, p: PrinterProfile): "path" | "download" | null {
  const transport = findTransport(drivers, p.transport.kind);
  if (transport?.fields.some((f) => f.kind === "file")) return "path";
  return transport?.toFile ? "download" : null;
}

/** 목록 한 줄에 보일 연결 설명. 모르는 연결이면 id라도 보여 준다 */
export function describeProfile(drivers: DriverList | null, p: PrinterProfile): string {
  const language = findLanguage(drivers, p.language);
  const transport = findTransport(drivers, p.transport.kind);
  const values = transport?.fields
    // 기기 id는 사람이 읽을 값이 아니다
    .filter((f) => f.kind !== "device")
    .map((f) => p.transport[f.key]).filter((v) => v != null && v !== "");
  return [
    language ? languageLabel(language) : p.language || "언어 모름",
    [transport?.name ?? (p.transport.kind || "연결 모름"), values?.join(":")].filter(Boolean).join(" "),
    `${p.dpi}dpi`,
  ].join(", ");
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** 옛 모양(driver, host, port)이나 빠진 칸이 와도 화면이 죽지 않게 맞춘다. 못 쓰면 null */
export function readProfile(raw: unknown): PrinterProfile | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || !raw.id) return null;
  const old = raw.driver === "zpl_tcp";
  const transport = isRecord(raw.transport)
    ? raw.transport
    : old
      ? { kind: "tcp", host: raw.host, port: raw.port }
      : {};
  return {
    id: raw.id,
    name: typeof raw.name === "string" && raw.name ? raw.name : raw.id,
    language: typeof raw.language === "string" ? raw.language : old ? "zpl" : "",
    transport: {
      ...(transport as FieldValues),
      kind: typeof transport.kind === "string" ? transport.kind : "",
    },
    dpi: typeof raw.dpi === "number" ? raw.dpi : 203,
    media: isRecord(raw.media) ? (raw.media as MediaOptions) : undefined,
    options: isRecord(raw.options) ? (raw.options as FieldValues) : undefined,
  };
}

export function readProfiles(raw: unknown): PrinterProfile[] {
  return Array.isArray(raw) ? raw.map(readProfile).filter((p) => p !== null) : [];
}

/** 입력 중인 값은 모두 글자. 빈 글자는 정하지 않음 */
export interface PrinterForm {
  name: string;
  language: string;
  transportKind: string;
  transport: Record<string, string>;
  dpi: number;
  media: { kind: MediaKind | ""; gapMm: string; density: string; speed: string };
  options: Record<string, string>;
}

const text = (v: string | number | null | undefined) => (v == null ? "" : String(v));

const defaults = (fields: FieldDef[]) =>
  Object.fromEntries(fields.map((f) => [f.key, text(f.default)]));

const existing = (fields: FieldDef[], values: FieldValues | null | undefined) =>
  Object.fromEntries(fields.map((f) => [f.key, text(values?.[f.key])]));

const NO_MEDIA: PrinterForm["media"] = { kind: "", gapMm: "", density: "", speed: "" };

const pickDpi = (dpi: number, { dpi: choices }: Capabilities) =>
  choices.includes(dpi) ? dpi : (choices[0] ?? dpi);

export function newForm(drivers: DriverList): PrinterForm {
  const language = drivers.languages[0];
  const transport = transportsFor(drivers, language)[0];
  return {
    name: "",
    language: language?.id ?? "",
    transportKind: transport?.id ?? "",
    transport: defaults(transport?.fields ?? []),
    dpi: language ? pickDpi(203, language.capabilities) : 203,
    media: NO_MEDIA,
    options: defaults(language?.options ?? []),
  };
}

export function formFrom(drivers: DriverList, p: PrinterProfile): PrinterForm {
  return {
    name: p.name,
    language: p.language,
    transportKind: p.transport.kind,
    transport: existing(findTransport(drivers, p.transport.kind)?.fields ?? [], p.transport),
    dpi: p.dpi,
    media: {
      kind: p.media?.kind ?? "",
      gapMm: text(p.media?.gapMm),
      density: text(p.media?.density),
      speed: text(p.media?.speed),
    },
    options: existing(findLanguage(drivers, p.language)?.options ?? [], p.options),
  };
}

/** 농도나 속도의 숫자는 언어마다 뜻이 달라, 언어를 바꾸면 용지 설정을 비운다 */
export function withLanguage(form: PrinterForm, language: LanguageInfo): PrinterForm {
  return {
    ...form,
    language: language.id,
    dpi: pickDpi(form.dpi, language.capabilities),
    media: NO_MEDIA,
    options: defaults(language.options),
  };
}

export const withTransport = (form: PrinterForm, transport: TransportInfo): PrinterForm => ({
  ...form,
  transportKind: transport.id,
  transport: defaults(transport.fields),
});

export const needsGap = (c: Capabilities, kind: MediaKind | "") =>
  c.gapLength && (kind === "gap" || kind === "mark");

function parseInteger(label: string, raw: string, min: number | null, max: number | null): number {
  const n = /^-?\d+$/.test(raw) ? Number(raw) : NaN;
  if (Number.isSafeInteger(n) && (min === null || n >= min) && (max === null || n <= max)) return n;
  const range =
    min !== null && max !== null ? `${min}~${max} 사이의 ` : min !== null ? `${min} 이상의 ` : max !== null ? `${max} 이하의 ` : "";
  throw new Error(`「${label}」에는 ${range}정수를 넣어 주세요`);
}

function parseFields(fields: FieldDef[], values: Record<string, string>): FieldValues {
  const out: FieldValues = {};
  for (const f of fields) {
    const raw = (values[f.key] ?? "").trim();
    if (!raw) {
      if (f.required) throw new Error(`「${f.label}」 칸을 채워 주세요`);
      continue;
    }
    if (f.kind === "select" && !f.choices.some((c) => c.value === raw)) {
      throw new Error(`「${f.label}」을 목록에서 다시 골라 주세요`);
    }
    out[f.key] = f.kind === "number" ? parseInteger(f.label, raw, f.min, f.max) : raw;
  }
  return out;
}

function parseMedia(c: Capabilities, media: PrinterForm["media"]): MediaOptions {
  const out: MediaOptions = {};
  if (media.kind && c.mediaKinds.includes(media.kind)) {
    out.kind = media.kind;
    if (needsGap(c, media.kind)) {
      const raw = media.gapMm.trim();
      if (!/^\d+(\.\d+)?$/.test(raw)) throw new Error("라벨 사이 길이를 mm로 넣어 주세요 (예: 2)");
      out.gapMm = Number(raw);
    }
  }
  for (const [key, label] of [["density", "농도"], ["speed", "속도"]] as const) {
    const range = c[key];
    const raw = media[key].trim();
    if (range && raw) out[key] = parseInteger(label, raw, range.min, range.max);
  }
  return out;
}

/** 이름을 비워 두면 쓰는 이름. 주소가 있으면 주소, 없으면 언어의 짧은 이름 */
export function autoName(drivers: DriverList, form: PrinterForm): string {
  const host = form.transport.host?.trim();
  return host || findLanguage(drivers, form.language)?.name.replace(/\s*\(.*\)$/, "") || "프린터";
}

/** 찾은 프린터를 묻지 않고 등록할 프로필. 같은 모델이 이미 있으면 번호를 붙인다 */
export function profileFromFound(found: FoundPrinter, names: string[]): PrinterProfile {
  let name = found.model;
  for (let n = 2; names.includes(name); n++) name = `${found.model} ${n}`;
  return {
    id: "",
    name,
    language: found.language,
    transport: { kind: "tcp", host: found.host, port: 9100 },
    dpi: found.dpi,
  };
}

const filled = <T extends object>(o: T) => (Object.keys(o).length > 0 ? o : undefined);

export function parseForm(drivers: DriverList, form: PrinterForm): Omit<PrinterProfile, "id"> {
  const name = form.name.trim() || autoName(drivers, form);
  const language = findLanguage(drivers, form.language);
  if (!language) throw new Error("프린터 언어를 골라 주세요");
  const transport = findTransport(drivers, form.transportKind);
  if (!transport) throw new Error("연결 방식을 골라 주세요");
  const { capabilities } = language;
  if (!capabilities.dpi.includes(form.dpi)) {
    throw new Error(`${language.name}에서 쓸 수 있는 해상도를 골라 주세요`);
  }
  return {
    name,
    language: language.id,
    transport: { ...parseFields(transport.fields, form.transport), kind: transport.id },
    dpi: form.dpi,
    media: filled(parseMedia(capabilities, form.media)),
    options: filled(parseFields(language.options, form.options)),
  };
}

/** 프린터 없이 저장할 때 쓸 해상도. 200과 203은 같은 밀도로 다룬다 */
export function exportTargetFor(language: LanguageInfo, labelDpi: number): ExportTarget {
  const { dpi } = language.capabilities;
  const same = dpi.includes(labelDpi)
    ? labelDpi
    : dpi.find((d) => mmToDots(100, d) === mmToDots(100, labelDpi));
  if (same === undefined) {
    throw new Error(
      `${language.name}은 ${labelDpi}dpi를 지원하지 않습니다. 라벨 해상도를 ${dpi.join(", ")} 중에서 골라 주세요`,
    );
  }
  return { language: language.id, dpi: same };
}

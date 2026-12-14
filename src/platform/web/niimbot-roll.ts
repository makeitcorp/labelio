// 님봇 라벨 롤. 장수는 프린터가 롤의 태그에서 읽어 주고, 크기는 롤 바코드로 님봇 서버에 묻는다
import type { PrinterStatus } from "@/ipc/commands";
import { mmToDots } from "@/model/units";

export interface NiimbotRoll {
  barcode: string;
  serial: string;
  /** 여유분까지 넣은 한도 */
  total: number;
  /** 지금까지 인쇄한 장수 */
  used: number;
  /** 롤에 적힌 장수. 옛 펌웨어는 주지 않는다 */
  nominal: number | null;
}

export interface RollSize {
  name: string;
  widthMm: number;
  heightMm: number;
}

const ascii = (bytes: Uint8Array) => String.fromCharCode(...bytes);

/**
 * 태그 정보 응답의 data. 태그가 없으면 null.
 * 펌웨어에 따라 뒤에 칸이 더 붙으므로 아는 데까지만 읽는다
 */
export function parseRoll(data: Uint8Array): NiimbotRoll | null {
  if (data.length < 16) return null;
  let at = 8; // 태그 고유 번호
  const text = () => {
    const length = data[at];
    const value = ascii(data.subarray(at + 1, at + 1 + length));
    at += 1 + length;
    return value;
  };
  const u16 = () => {
    const value = (data[at] << 8) | data[at + 1];
    at += 2;
    return value;
  };
  const barcode = text();
  const serial = text();
  if (at + 5 > data.length) return null;
  const total = u16();
  const used = u16();
  at += 1; // 용지 종류
  // 뒤에 고유 번호(8바이트)만 남았으면 장수 칸이 없는 펌웨어다
  const nominal = data.length - at >= 10 ? u16() : null;
  return { barcode, serial, total, used, nominal: nominal || null };
}

/** 남은 장수. 롤에 적힌 장수를 알면 그것을 기준으로 적게 잡는다 */
export function rollLeft({ total, used, nominal }: NiimbotRoll): number {
  return Math.max(0, (nominal ?? total) - used);
}

const LOOKUP = "https://print.niimbot.com/api/template/getCloudTemplateByOneCode";

/** 못 찾거나 연결이 안 되면 null. 인쇄를 막을 일이 아니다 */
export async function lookupRollSize(
  barcode: string,
  fetcher: typeof fetch = fetch,
  timeoutMs = 5000,
): Promise<RollSize | null> {
  if (!barcode) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetcher(LOOKUP, {
      method: "POST",
      headers: { "Content-Type": "application/json", "niimbot-user-agent": "AppVersionName/999.0.0" },
      body: JSON.stringify({ oneCode: barcode }),
      signal: controller.signal,
    });
    if (!response.ok) return null;
    const { data } = (await response.json()) as {
      data?: { name?: unknown; width?: unknown; height?: unknown; rotate?: unknown } | null;
    };
    const width = Number(data?.width);
    const height = Number(data?.height);
    if (!(width > 0) || !(height > 0)) return null;
    // 서버 값은 편집 화면 기준이다. 돌려 찍는 롤은 가로세로를 바꿔야 롤에서 나오는 방향이 된다
    const turned = data?.rotate === 90 || data?.rotate === 270;
    return {
      name: typeof data?.name === "string" ? data.name : "",
      widthMm: turned ? height : width,
      heightMm: turned ? width : height,
    };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export function rollStatus(roll: NiimbotRoll | null, size: RollSize | null, dpi: number): PrinterStatus {
  const base = {
    online: true,
    paused: null,
    ribbonOut: null,
    headOpen: null,
    labelWidthDots: null,
    labelLengthDots: null,
  };
  if (roll === null) {
    return {
      ...base,
      ready: true,
      paperOut: null,
      message: "연결됨. 용지 태그를 읽지 못해 종류와 남은 장수를 모릅니다",
    };
  }
  const left = rollLeft(roll);
  // 적힌 장수를 넘겨도 여유분이 남아 있으면 나온다
  const spare = roll.total > roll.used;
  const parts = [
    size ? `${size.widthMm} x ${size.heightMm}mm` : "크기 모름",
    left > 0 ? `${left}장 남음` : spare ? "거의 다 썼습니다" : "용지를 다 썼습니다",
  ];
  return {
    ...base,
    ready: spare,
    paperOut: !spare,
    labelWidthDots: size ? mmToDots(size.widthMm, dpi) : null,
    labelLengthDots: size ? mmToDots(size.heightMm, dpi) : null,
    message: `용지 ${parts.join(", ")}`,
  };
}

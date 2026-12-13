// 님봇의 설명. 라이브러리를 불러오지 않고도 프린터 추가 폼을 그릴 수 있게 나눠 둔다
import type { LanguageInfo, PrinterProfile } from "@/ipc/commands";

export const NIIMBOT_ID = "niimbot";

const SERVICE = "e7810a71-73ae-499d-8c15-faa9aef0c3f2";

/** 서비스를 광고하지 않는 기종이 있어 라이브러리처럼 이름 첫 글자로도 찾는다 */
export const NIIMBOT_BLUETOOTH = {
  filters: [{ services: [SERVICE] }, ...["B", "C", "D", "E", "H", "M", "N"].map((namePrefix) => ({ namePrefix }))],
  optionalServices: [SERVICE],
};

/** 좌우 보정으로 밀 수 있는 최대 도트 */
export const MAX_OFFSET_DOTS = 24;

/** 저장된 값은 손으로 고쳤을 수 있어 범위를 다시 맞춘다 */
export function offsetOf({ options }: Pick<PrinterProfile, "options">): number {
  const dots = Math.trunc(Number(options?.offsetDots)) || 0;
  return Math.max(-MAX_OFFSET_DOTS, Math.min(MAX_OFFSET_DOTS, dots));
}

export const NIIMBOT: LanguageInfo = {
  id: NIIMBOT_ID,
  name: "님봇 (NIIMBOT)",
  capabilities: {
    dpi: [203, 300],
    // 끼워진 롤의 크기와 남은 장수를 알려 준다. 뚜껑·용지 걸림은 인쇄할 때 알려 준다
    status: true,
    copies: true,
    mediaKinds: ["gap", "mark", "continuous"],
    gapLength: false,
    density: { min: 1, max: 5 },
    speed: null,
    exportExtension: null,
    experimental: true,
  },
  options: [
    {
      key: "offsetDots",
      label: "좌우 보정 (도트, 8도트 = 1mm, +는 오른쪽)",
      kind: "number",
      required: false,
      default: null,
      placeholder: "0",
      min: -MAX_OFFSET_DOTS,
      max: MAX_OFFSET_DOTS,
      choices: [],
    },
  ],
  transports: ["web-bluetooth", "web-serial"],
};

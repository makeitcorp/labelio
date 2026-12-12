// 님봇의 설명. 라이브러리를 불러오지 않고도 프린터 추가 폼을 그릴 수 있게 나눠 둔다
import type { LanguageInfo } from "@/ipc/commands";

export const NIIMBOT_ID = "niimbot";

const SERVICE = "e7810a71-73ae-499d-8c15-faa9aef0c3f2";

/** 서비스를 광고하지 않는 기종이 있어 라이브러리처럼 이름 첫 글자로도 찾는다 */
export const NIIMBOT_BLUETOOTH = {
  filters: [{ services: [SERVICE] }, ...["B", "C", "D", "E", "H", "M", "N"].map((namePrefix) => ({ namePrefix }))],
  optionalServices: [SERVICE],
};

export const NIIMBOT: LanguageInfo = {
  id: NIIMBOT_ID,
  name: "님봇 (NIIMBOT)",
  capabilities: {
    dpi: [203, 300],
    // 물을 때마다 블루투스로 새로 붙어야 해서 묻지 않는다. 뚜껑·용지 문제는 인쇄할 때 알려 준다
    status: false,
    copies: true,
    mediaKinds: ["gap", "mark", "continuous"],
    gapLength: false,
    density: { min: 1, max: 5 },
    speed: null,
    exportExtension: null,
    experimental: true,
  },
  options: [],
  transports: ["web-bluetooth", "web-serial"],
};

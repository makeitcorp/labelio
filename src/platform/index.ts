// 실행 환경을 보고 구현을 고르는 유일한 곳. 다른 파일은 platform.capabilities로만 갈라진다
import { tauriPlatform } from "./tauri";
import { isTauri } from "./tauri-env";
import type { Platform } from "./types";
import { webPlatform } from "./web";

// `vite build --mode web`은 앞 조건이 상수가 되어 Tauri 코드가 결과물에서 빠진다
export const platform: Platform =
  import.meta.env.MODE !== "web" && isTauri() ? tauriPlatform : webPlatform;

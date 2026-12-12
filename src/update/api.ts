// 업데이트 플러그인 호출을 감싼다. 테스트는 같은 모양의 가짜를 넣는다.
import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";

const CHECK_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;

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

// 플러그인은 쓸 때 불러온다. Tauri 밖(테스트, 브라우저)에서 import만으로 죽지 않게
export const tauriUpdateApi: UpdateApi = {
  check: async () => {
    if (!isTauri()) throw new Error("앱에서만 업데이트를 확인할 수 있습니다");
    const { check } = await import("@tauri-apps/plugin-updater");
    const update = await check({ timeout: CHECK_TIMEOUT_MS });
    if (!update) return null;
    return {
      version: update.version,
      notes: update.body ?? "",
      download: (onProgress) => {
        let received = 0;
        let total: number | null = null;
        return update.download(
          (e) => {
            if (e.event === "Started") total = e.data.contentLength ?? null;
            else if (e.event === "Progress") received += e.data.chunkLength;
            onProgress(received, total);
          },
          { timeout: DOWNLOAD_TIMEOUT_MS },
        );
      },
      install: () => update.install(),
      close: () => update.close(),
    };
  },
  relaunch: async () => {
    const { relaunch } = await import("@tauri-apps/plugin-process");
    await relaunch();
  },
};

export async function appVersion(): Promise<string | null> {
  return isTauri() ? getVersion() : null;
}

/** 개발 실행에서는 설치할 것이 없고 확인할 때마다 오류만 난다 */
export const canAutoCheck = () => isTauri() && !import.meta.env.DEV;

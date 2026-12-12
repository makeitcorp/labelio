// 오프라인 실행과 새 버전 알림. 서비스 워커 본체는 web/service-worker.js, 빌드는 web/pwa.ts
import type { UpdateApi } from "../types";

export const canWorkOffline =
  import.meta.env.MODE === "web" &&
  import.meta.env.PROD &&
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator;

let registering: Promise<ServiceWorkerRegistration> | null = null;

const register = () =>
  (registering ??= navigator.serviceWorker
    .register(new URL("sw.js", document.baseURI), { updateViaCache: "none" })
    .catch((e: unknown) => {
      registering = null;
      throw e;
    }));

/** 실패해도 온라인에서는 그대로 쓸 수 있다 */
export function startOffline() {
  if (canWorkOffline) void register().catch((e) => console.warn("오프라인 준비 실패", e));
}

const settled = (worker: ServiceWorker, done: ServiceWorkerState) =>
  new Promise<void>((resolve, reject) => {
    const look = () => {
      if (worker.state === done || worker.state === "activated") resolve();
      else if (worker.state === "redundant") reject(new Error("새 버전을 준비하지 못했습니다"));
      else return;
      worker.removeEventListener("statechange", look);
    };
    worker.addEventListener("statechange", look);
    look();
  });

const askVersion = (worker: ServiceWorker) =>
  new Promise<string>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => resolve("새 버전"), 3_000);
    port1.onmessage = (e: MessageEvent<string>) => {
      clearTimeout(timer);
      resolve(e.data);
    };
    worker.postMessage("version", [port2]);
  });

/** 새 화면은 서비스 워커가 뒤에서 미리 받아 둔다. 설치는 그것으로 갈아타는 일이다 */
export function webUpdates(beforeReload: () => void): UpdateApi {
  return {
    check: async () => {
      if (!canWorkOffline) throw new Error("이 화면에서는 새 버전을 확인할 수 없습니다.");
      const registration = await register();
      await registration.update();
      const worker = registration.waiting ?? registration.installing;
      // 처음 방문한 사람에게는 지금 화면이 곧 최신이다
      if (!worker || !registration.active) return null;
      return {
        version: await askVersion(worker),
        notes: "",
        download: async (onProgress) => {
          onProgress(0, null);
          await settled(worker, "installed");
        },
        install: async () => {
          worker.postMessage("activate");
          await settled(worker, "activated");
        },
        close: async () => {},
      };
    },
    relaunch: async () => {
      beforeReload();
      location.reload();
    },
  };
}

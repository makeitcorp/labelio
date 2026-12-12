// 업데이트 흐름: 확인 -> 알림 -> (눌러야) 내려받기 -> (눌러야) 설치하고 다시 시작
import { createStore } from "zustand/vanilla";
import type { FoundUpdate, UpdateApi } from "@/platform/types";
import { updateErrorText } from "./text";

export type UpdatePhase =
  | { step: "idle" }
  | { step: "checking"; manual: boolean }
  | { step: "available"; version: string; notes: string; error?: string }
  | { step: "downloading"; version: string; received: number; total: number | null }
  | { step: "ready"; version: string; error?: string }
  | { step: "installing"; version: string };

export interface UpdateState {
  phase: UpdatePhase;
  /** 「나중에」를 누른 버전. 저장하지 않으므로 앱을 다시 켜면 다시 알린다 */
  hiddenVersion: string | null;
}

export interface UpdaterDeps {
  api: UpdateApi;
  notify: { info: (message: string) => void; error: (message: string) => void };
}

/** 저장하지 않은 변경이 있으면 계속할지 묻는다. 변경이 없으면 true */
export type ConfirmRestart = () => Promise<boolean>;

/** 알림 카드를 보여 줄지 */
export function isNoticeVisible({ phase, hiddenVersion }: UpdateState): boolean {
  return phase.step !== "idle" && phase.step !== "checking" && phase.version !== hiddenVersion;
}

export function createUpdater({ api, notify }: UpdaterDeps) {
  const store = createStore<UpdateState>(() => ({
    phase: { step: "idle" },
    hiddenVersion: null,
  }));
  const setPhase = (phase: UpdatePhase) => store.setState({ phase });

  let found: FoundUpdate | null = null;
  let installed = false;
  let restarting = false;

  const check = async (manual: boolean) => {
    const { phase } = store.getState();
    if (phase.step === "checking") {
      // 자동 확인 중에 사용자가 눌렀으면 결과를 알려 줘야 한다
      if (manual) setPhase({ step: "checking", manual: true });
      return;
    }
    if (phase.step === "downloading" || phase.step === "ready" || phase.step === "installing") {
      if (manual) store.setState({ hiddenVersion: null });
      return;
    }

    const askedByUser = () => {
      const now = store.getState().phase;
      return now.step === "checking" && now.manual;
    };
    setPhase({ step: "checking", manual });
    try {
      const next = await api.check();
      const byUser = askedByUser();
      // 다시 확인하면 이전 결과가 쥐고 있던 자원을 놓는다
      void found?.close().catch(() => {});
      found = next;
      if (!next) {
        setPhase({ step: "idle" });
        if (byUser) notify.info("최신 버전입니다");
        return;
      }
      if (byUser) store.setState({ hiddenVersion: null });
      setPhase({ step: "available", version: next.version, notes: next.notes });
    } catch (e) {
      const byUser = askedByUser();
      // 이미 찾아 둔 버전이 있으면 이번 실패로 지우지 않는다
      setPhase(phase.step === "available" ? phase : { step: "idle" });
      if (byUser) notify.error(updateErrorText(e, "업데이트를 확인하지 못했습니다"));
      else console.warn("업데이트 자동 확인 실패", e);
    }
  };

  const download = async () => {
    const { phase } = store.getState();
    if (phase.step !== "available" || !found) return;
    const { version, notes } = phase;
    setPhase({ step: "downloading", version, received: 0, total: null });
    try {
      await found.download((received, total) => {
        if (store.getState().phase.step !== "downloading") return;
        setPhase({ step: "downloading", version, received, total });
      });
      setPhase({ step: "ready", version });
    } catch (e) {
      setPhase({
        step: "available",
        version,
        notes,
        error: updateErrorText(e, "내려받지 못했습니다. 다시 시도해 주세요."),
      });
    }
  };

  /** Windows는 설치를 시작하면 앱이 꺼지므로, 확인을 받은 뒤에야 설치한다 */
  const installAndRestart = async (confirmRestart: ConfirmRestart) => {
    const { phase } = store.getState();
    if (phase.step !== "ready" || !found || restarting) return;
    restarting = true;
    const { version } = phase;
    try {
      if (!(await confirmRestart())) return;
      setPhase({ step: "installing", version });
      if (!installed) {
        await found.install();
        installed = true;
      }
      await api.relaunch();
    } catch (e) {
      setPhase({
        step: "ready",
        version,
        error: installed
          ? "설치는 끝났지만 다시 시작하지 못했습니다. 앱을 직접 껐다 켜 주세요."
          : updateErrorText(e, "설치하지 못했습니다. 다시 시도해 주세요."),
      });
    } finally {
      restarting = false;
    }
  };

  const later = () => {
    const { phase } = store.getState();
    if ("version" in phase) store.setState({ hiddenVersion: phase.version });
  };

  return { store, check, download, installAndRestart, later };
}

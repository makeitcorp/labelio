import * as React from "react";
import type { MonoPreview } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import type { LabelDoc } from "@/model/types";
import { platform } from "@/platform";
import { renderMono } from "./mono";

interface PreviewState {
  result: MonoPreview | null;
  error: string | null;
  loading: boolean;
}

/** 문서가 바뀌면 잠깐 기다렸다가 1비트 미리보기를 만든다 */
export function useMonoPreview(doc: LabelDoc, delayMs = 150): PreviewState {
  const [state, setState] = React.useState<PreviewState>({
    result: null,
    error: null,
    loading: platform.capabilities.monoPreview,
  });

  React.useEffect(() => {
    if (!platform.capabilities.monoPreview) return;
    // 문서마다 따로 갖는 표시라, 늦게 끝난 옛 요청은 자기 것이 꺼진 걸 보고 버린다
    let stale = false;
    setState((s) => ({ ...s, loading: true }));
    const timer = setTimeout(async () => {
      try {
        const result = await renderMono(doc);
        if (!stale) setState({ result, error: null, loading: false });
      } catch (e) {
        // 옛 그림을 남겨 두면 지금 라벨로 착각한다
        if (!stale) {
          setState({
            result: null,
            error: errorMessage(e, "미리보기를 만들지 못했습니다"),
            loading: false,
          });
        }
      }
    }, delayMs);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [doc, delayMs]);

  return state;
}

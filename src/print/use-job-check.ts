import * as React from "react";
import { checkDoc, renderDocToPng } from "@/editor";
import { errorMessage } from "@/lib/error-message";
import { applyVars } from "@/model/vars";
import { checkJob, type Finding, type PrintJob } from "./job";

export interface JobCheck {
  /** 검사한 결과. 검사 중이거나 실패했으면 null */
  findings: Finding[] | null;
  error: string | null;
  done: number;
}

/** 인쇄 전 검사. 처음 한 번과 recheck를 부를 때 돈다 */
export function useJobCheck(job: PrintJob, enabled: boolean): JobCheck & { recheck: () => void } {
  const [round, setRound] = React.useState(0);
  const [state, setState] = React.useState<JobCheck>({ findings: null, error: null, done: 0 });

  React.useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setState({ findings: null, error: null, done: 0 });
    void (async () => {
      try {
        // 글꼴과 그림이 준비돼야 크기를 제대로 잰다. 여기서 나는 오류는 검사 결과로 다시 나온다
        const first = job.rows[0];
        if (first) await renderDocToPng(applyVars(job.doc, first.row)).catch(() => {});
        const findings = await checkJob(
          job,
          checkDoc,
          (done) => !cancelled && setState((s) => ({ ...s, done })),
          () => cancelled,
        );
        if (!cancelled && findings) setState({ findings, error: null, done: job.rows.length });
      } catch (e) {
        if (!cancelled) {
          setState({
            findings: null,
            error: errorMessage(e, "인쇄 전 검사를 하지 못했습니다"),
            done: 0,
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [job, enabled, round]);

  return { ...state, recheck: () => setRound((n) => n + 1) };
}

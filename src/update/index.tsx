import * as React from "react";
import { CircleArrowUp, EllipsisVertical, RefreshCw, X } from "lucide-react";
import { toast } from "sonner";
import { useStore } from "zustand";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useConfirm } from "@/hooks/use-confirm";
import { platform } from "@/platform";
import { useDocStore } from "@/store/doc-store";
import { progressPercent, summarizeNotes } from "./text";
import { createUpdater, isNoticeVisible } from "./updater";

const AUTO_CHECK_DELAY_MS = 5_000;
const canUpdate = platform.capabilities.updater;
/** 개발 실행에서는 설치할 것이 없고 확인할 때마다 오류만 난다 */
const canAutoCheck = canUpdate && !import.meta.env.DEV;

const updater = createUpdater({
  api: platform.updates,
  notify: { info: (m) => toast.success(m), error: (m) => toast.error(m) },
});

let autoChecked = false;

function Progress({ received, total }: { received: number; total: number | null }) {
  const percent = progressPercent(received, total);
  return (
    <div className="flex flex-col gap-1">
      <div
        role="progressbar"
        aria-label="업데이트 내려받기"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent ?? undefined}
        className="h-1.5 overflow-hidden rounded-full bg-muted"
      >
        <div
          className={percent === null ? "h-full animate-pulse bg-primary/50" : "h-full bg-primary"}
          style={{ width: `${percent ?? 100}%` }}
        />
      </div>
      <p className="text-xs text-muted-foreground tabular-nums">
        {percent === null ? `${(received / 1024 / 1024).toFixed(1)}MB 받음` : `${percent}%`}
      </p>
    </div>
  );
}

/** 새 버전 알림. 작업을 가리지 않게 캔버스 왼쪽 아래 구석에 뜬다 */
export function UpdateNotice() {
  const confirm = useConfirm();
  const state = useStore(updater.store);
  const { phase } = state;

  React.useEffect(() => {
    if (autoChecked || !canAutoCheck) return;
    const timer = setTimeout(() => {
      autoChecked = true;
      void updater.check(false);
    }, AUTO_CHECK_DELAY_MS);
    return () => clearTimeout(timer);
  }, []);

  if (!isNoticeVisible(state) || phase.step === "idle" || phase.step === "checking") return null;

  const restart = () =>
    updater.installAndRestart(async () => {
      // 입력칸은 포커스를 잃어야 값을 확정하고 dirty가 켜진다
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      if (!useDocStore.getState().dirty) return true;
      return confirm({
        title: "저장하지 않은 변경이 있습니다",
        description: "다시 시작하면 지금 라벨에서 바꾼 내용이 사라집니다. 먼저 저장해 주세요.",
        confirmText: "저장하지 않고 다시 시작",
        destructive: true,
      });
    });

  const notes = phase.step === "available" ? summarizeNotes(phase.notes) : "";
  const error = phase.step === "available" || phase.step === "ready" ? phase.error : undefined;
  const canHide = phase.step === "available" || phase.step === "ready";

  return (
    <section
      aria-label="업데이트"
      className="fixed bottom-3 left-15 z-40 max-md:bottom-20 max-md:left-3 flex w-72 flex-col gap-2 rounded-lg border bg-popover p-3 text-sm text-popover-foreground shadow-md"
    >
      <div className="flex items-center gap-2">
        <CircleArrowUp className="size-4 shrink-0" />
        <h2 role="status" className="min-w-0 flex-1 truncate font-medium">
          {phase.step === "available" && `새 버전 ${phase.version}이 있습니다`}
          {phase.step === "downloading" && `${phase.version} 내려받는 중`}
          {phase.step === "ready" && `${phase.version} 설치 준비가 끝났습니다`}
          {phase.step === "installing" && `${phase.version} 설치하는 중`}
        </h2>
        {canHide && (
          <Button variant="ghost" size="icon-xs" aria-label="닫기" onClick={updater.later}>
            <X />
          </Button>
        )}
      </div>
      {notes && (
        <p className="max-h-24 overflow-y-auto text-xs whitespace-pre-line text-muted-foreground">
          {notes}
        </p>
      )}
      {phase.step === "downloading" && <Progress received={phase.received} total={phase.total} />}
      {phase.step === "ready" && !error && (
        <p className="text-xs text-muted-foreground">앱을 다시 시작하면 새 버전으로 바뀝니다.</p>
      )}
      {error && (
        <p role="alert" className="text-xs text-destructive">
          {error}
        </p>
      )}
      {canHide && (
        <div className="flex justify-end gap-1.5">
          <Button variant="ghost" size="sm" onClick={updater.later}>
            나중에
          </Button>
          {phase.step === "available" ? (
            <Button size="sm" onClick={() => void updater.download()}>
              지금 설치
            </Button>
          ) : (
            <Button size="sm" onClick={() => void restart()}>
              다시 시작
            </Button>
          )}
        </div>
      )}
    </section>
  );
}

/** 상단 막대의 더보기 메뉴. 업데이트 확인과 현재 버전 */
export function UpdateMenu() {
  const checking = useStore(updater.store, (s) => s.phase.step === "checking");
  const [version, setVersion] = React.useState<string | null>(null);

  React.useEffect(() => {
    let alive = true;
    platform.appVersion().then(
      (v) => alive && setVersion(v),
      () => {},
    );
    return () => {
      alive = false;
    };
  }, []);

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={<Button variant="ghost" size="icon-sm" aria-label="더보기" title="더보기" />}
      >
        <EllipsisVertical />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-48">
        {canUpdate && (
          <>
            <DropdownMenuItem disabled={checking} onClick={() => void updater.check(true)}>
              <RefreshCw />
              {checking ? "확인하는 중" : "업데이트 확인"}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
          </>
        )}
        <p className="px-1.5 py-1 text-xs text-muted-foreground">
          라벨리오{version && ` ${version}`}
        </p>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

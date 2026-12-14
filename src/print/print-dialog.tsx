import * as React from "react";
import {
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleXIcon,
  FileOutputIcon,
  Loader2Icon,
  PrinterIcon,
  RefreshCwIcon,
  TriangleAlertIcon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { parseIntIn } from "@/data/int";
import { renderDocToPng } from "@/editor";
import { useConfirm } from "@/hooks/use-confirm";
import type { PrinterProfile, PrintPage } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { cn } from "@/lib/utils";
import { MAX_COPIES, MAX_PRINT_ROWS, totalLabels } from "@/model/data";
import { applyVars } from "@/model/vars";
import { platform } from "@/platform";
import { PrintRotationNote } from "@/preview/print-rotation-note";
import { MonoImage } from "@/preview/mono-image";
import { useMonoPreview } from "@/preview/use-mono-preview";
import { useDataStore } from "@/store/data-store";
import { useDocStore } from "@/store/doc-store";
import { printWarnings } from "./checks";
import { formatRows, makeJob, yieldToUi } from "./job";
import { useJobCheck } from "./use-job-check";
import type { StatusState } from "./use-printers";

const CONFIRM_OVER = 20;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  printer: PrinterProfile;
  /** 상태를 물을 수 있는 프린터인지 */
  hasStatus: boolean;
  /** 프린터가 아니라 정해 둔 파일에 쓰는지, 새로 내려받는지 */
  toFile: "path" | "download" | null;
  statusState: StatusState;
  onRefreshStatus: () => void;
}

/** 막지 않는 경고의 글자색. 막는 문제(빨강)와 구분한다 */
const WARNING_TEXT = "text-amber-700 dark:text-amber-400";

export function PrintDialog({ open, onOpenChange, ...props }: Props) {
  // 확인창을 누르거나 보내는 중일 때 바깥 클릭·Esc로 닫히지 않게 한다
  const locked = React.useRef(false);
  // 그림을 준비하는 중에 닫으면 인쇄 취소다. 닫히는 애니메이션 동안에도 바로 멈춰야 한다
  const cancelled = React.useRef(false);
  const handleOpenChange = (next: boolean) => {
    if (!next && locked.current) return;
    if (!next) cancelled.current = true;
    onOpenChange(next);
  };
  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>{props.toFile ? "파일로 저장" : "인쇄"}</DialogTitle>
          <DialogDescription>
            {props.toFile === "download"
              ? "인쇄 명령을 파일로 내려받습니다. 프린터로는 보내지 않습니다."
              : props.toFile
                ? `${props.printer.name}에 정해 둔 파일에 인쇄 명령을 씁니다. 파일에 있던 내용은 지워집니다.`
                : `${props.printer.name}(으)로 보냅니다.`}
          </DialogDescription>
        </DialogHeader>
        <PrintBody
          {...props}
          locked={locked}
          cancelled={cancelled}
          onClose={() => onOpenChange(false)}
        />
      </DialogContent>
    </Dialog>
  );
}

type Phase = { step: "idle" } | { step: "rendering"; done: number } | { step: "sending" };

function PrintBody({
  printer,
  hasStatus,
  toFile,
  statusState,
  onRefreshStatus,
  locked,
  cancelled,
  onClose,
}: Omit<Props, "open" | "onOpenChange"> & {
  locked: React.RefObject<boolean>;
  cancelled: React.RefObject<boolean>;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  // 연 순간의 양식과 표로 고정한다. 검사하고 미리 본 것과 다른 것이 인쇄되면 안 된다
  const [job] = React.useState(() => {
    const { doc, previewVars } = useDocStore.getState();
    const { table, checked } = useDataStore.getState();
    return makeJob(doc, table, checked, previewVars);
  });
  const { doc, rows } = job;
  const [activeIndex, setActiveIndex] = React.useState(0);
  const [copiesText, setCopiesText] = React.useState("1");
  const [phase, setPhase] = React.useState<Phase>({ step: "idle" });
  const [printError, setPrintError] = React.useState<string | null>(null);
  const alive = React.useRef(true);
  const running = React.useRef(false);

  React.useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const active = rows[activeIndex];
  const activeDoc = React.useMemo(() => (active ? applyVars(doc, active.row) : doc), [doc, active]);
  const preview = useMonoPreview(activeDoc);

  const tooMany = rows.length > MAX_PRINT_ROWS;
  const check = useJobCheck(job, !tooMany);
  const blockers = check.findings?.filter((f) => f.blocking) ?? [];

  const uniformCopies = parseIntIn(copiesText, 1, MAX_COPIES);
  const copiesValid = job.usesCopiesColumn || uniformCopies !== null;
  const printRows = job.usesCopiesColumn
    ? rows
    : rows.map((r) => ({ ...r, copies: uniformCopies ?? 0 }));
  const total = totalLabels(printRows);
  const busy = phase.step !== "idle";
  const canPrint =
    copiesValid &&
    !busy &&
    rows.length > 0 &&
    !tooMany &&
    preview.error === null &&
    check.findings !== null &&
    blockers.length === 0;

  const notices = [
    ...(statusState.error ? [statusState.error] : []),
    ...printWarnings(doc.label, printer, statusState.status),
    ...job.notices,
  ].map((message) => ({ message, blocking: false }));
  if (check.error) notices.unshift({ message: check.error, blocking: true });
  if (tooMany) {
    notices.unshift({
      message: `한 번에 ${MAX_PRINT_ROWS}행까지 인쇄할 수 있습니다 (지금 ${rows.length}행). 데이터에서 행을 나눠 골라 주세요`,
      blocking: true,
    });
  }
  // 같은 문구를 상태 줄과 경고 목록에 두 번 적지 않는다
  const statusText = statusState.error ?? statusState.status?.message;
  const statusShown = statusText !== undefined && notices.some((n) => n.message === statusText);
  const findings = (check.findings ?? []).map((f) => ({
    message: job.fromTable
      ? `${f.message}: ${
          f.sourceRows.length > 1 && f.sourceRows.length === rows.length + job.problems.length
            ? "모든 행"
            : formatRows(f.sourceRows)
        }`
      : f.message,
    blocking: f.blocking,
  }));
  const messages = [...findings, ...notices].sort(
    (a, b) => Number(b.blocking) - Number(a.blocking),
  );
  const blockingCount = messages.filter((m) => m.blocking).length;
  const warningCount = messages.length - blockingCount;

  const print = async () => {
    if (!canPrint || running.current) return;
    running.current = true;
    cancelled.current = false;
    locked.current = true;
    setPrintError(null);
    try {
      // 값을 못 받은 변수는 {{이름}}이 종이에 그대로 찍힌다. 라벨을 버리기 전에 한 번 묻는다
      if (
        job.rawVars.length > 0 &&
        !(await confirm({
          title: "변수 이름이 그대로 인쇄됩니다",
          description: `${job.rawVars.map((n) => `{{${n}}}`).join(", ")}에 넣을 값이 없습니다. ${
            job.fromTable ? "「데이터」에서 열을 연결하면 값이 들어갑니다." : "「데이터」에서 값을 넣으면 채워집니다."
          }`,
          confirmText: "그대로 인쇄",
        }))
      ) {
        return;
      }
      if (
        !toFile &&
        total > CONFIRM_OVER &&
        !(await confirm({
          title: `${total}장을 인쇄할까요?`,
          description: `${printer.name}에서 라벨 ${total}장이 나옵니다.`,
          confirmText: `${total}장 인쇄`,
        }))
      ) {
        return;
      }
      locked.current = false;
      const pages: PrintPage[] = [];
      for (const { row, copies } of printRows) {
        setPhase({ step: "rendering", done: pages.length });
        // 양보하지 않으면 다 그릴 때까지 진행 표시도 취소도 먹지 않는다
        await yieldToUi();
        pages.push({ pngDataUrl: await renderDocToPng(applyVars(doc, row), { forPrint: true }), copies });
        if (cancelled.current || !alive.current) return;
      }
      locked.current = true;
      setPhase({ step: "sending" });
      const { sent } = await platform.printLabels(printer.id, pages, doc.mono);
      toast.success(
        toFile ? `라벨 ${sent}장의 명령을 파일에 저장했습니다` : `라벨 ${sent}장을 프린터로 보냈습니다`,
      );
      onClose();
    } catch (e) {
      // 일부만 나왔을 수 있어, 몇 장째인지 적힌 문구가 사라지지 않게 자리에 남긴다
      setPrintError(errorMessage(e, toFile ? "저장하지 못했습니다" : "인쇄하지 못했습니다"));
    } finally {
      running.current = false;
      locked.current = false;
      setPhase({ step: "idle" });
    }
  };

  return (
    <div className="flex min-h-0 min-w-0 flex-col gap-4">
      {/* 창이 낮아도 장수와 인쇄 버튼은 늘 보이게 가운데만 스크롤한다 */}
      <div className="-mx-1 flex min-h-0 flex-col gap-4 overflow-y-auto px-1 *:shrink-0">
        <div className="flex min-h-20 items-center justify-center rounded-md bg-muted p-3">
          {rows.length === 0 ? (
            <p className="text-center text-muted-foreground">
              {job.problems.length > 0
                ? "장수가 잘못되어 인쇄할 수 있는 행이 없습니다."
                : "인쇄할 행이 없습니다. 데이터에서 행을 선택하거나 장수를 확인하세요."}
            </p>
          ) : preview.error ? (
            <p role="alert" className="text-center break-all text-destructive">
              {preview.error}
            </p>
          ) : preview.result ? (
            <MonoImage preview={preview.result} className="h-auto max-h-[min(14rem,25vh)] w-auto max-w-full" />
          ) : (
            <Loader2Icon className="size-5 animate-spin text-muted-foreground" />
          )}
        </div>

        <PrintRotationNote label={doc.label} />

        {job.fromTable && active && (
          <div className="flex items-center justify-center gap-2 text-xs tabular-nums">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="이전 라벨"
              disabled={activeIndex === 0}
              onClick={() => setActiveIndex(activeIndex - 1)}
            >
              <ChevronLeftIcon />
            </Button>
            <span>
              {activeIndex + 1} / {rows.length}
              <span className="text-muted-foreground">
                {" "}
                (표 {active.sourceRow + 1}행
                {job.usesCopiesColumn && `, ${active.copies}장`})
              </span>
            </span>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="다음 라벨"
              disabled={activeIndex === rows.length - 1}
              onClick={() => setActiveIndex(activeIndex + 1)}
            >
              <ChevronRightIcon />
            </Button>
          </div>
        )}

        {hasStatus && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">
              프린터 상태:{" "}
              {statusState.loading
                ? "확인하는 중"
                : statusShown
                  ? "확인이 필요합니다 (아래 경고)"
                  : (statusState.error ?? statusState.status?.message ?? "모름")}
            </span>
            <Button
              variant="ghost"
              size="xs"
              disabled={statusState.loading || busy}
              onClick={onRefreshStatus}
            >
              <RefreshCwIcon />
              다시 확인
            </Button>
          </div>
        )}

        {!tooMany && (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <span className="min-w-0 flex-1 truncate">
              라벨 내용 검사:{" "}
              {check.error
                ? "실패"
                : check.findings === null
                  ? `${check.done} / ${rows.length} 확인하는 중`
                  : check.findings.length === 0
                    ? "문제 없음"
                    : check.findings.some((f) => f.blocking)
                      ? `인쇄할 수 없는 문제 ${check.findings.filter((f) => f.blocking).length}가지`
                      : "막는 문제 없음"}
            </span>
            <Button
              variant="ghost"
              size="xs"
              disabled={busy || (check.findings === null && check.error === null)}
              onClick={check.recheck}
            >
              <RefreshCwIcon />
              다시 검사
            </Button>
          </div>
        )}

        {messages.length > 0 && (
          <ul
            className={cn(
              "flex flex-col gap-1 rounded-md p-2 text-xs",
              blockingCount > 0 ? "bg-destructive/10" : "bg-amber-500/10",
            )}
          >
            {messages.map((m) => (
              <li
                key={m.message}
                className={cn("flex gap-1.5", m.blocking ? "font-medium text-destructive" : WARNING_TEXT)}
              >
                {m.blocking ? (
                  <CircleXIcon className="mt-0.5 size-3.5 shrink-0" />
                ) : (
                  <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
                )}
                <span className="min-w-0 break-words">
                  {m.blocking && "인쇄 불가: "}
                  {m.message}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      {printError && (
        <p
          role="alert"
          className="max-h-20 shrink-0 overflow-y-auto rounded-md bg-destructive/10 p-2 break-all text-destructive"
        >
          {printError}
        </p>
      )}

      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border pt-4">
        {/* 목록이 스크롤 아래에 가려져 있어도 누르기 전에 알 수 있게 한다 */}
        {messages.length > 0 && (
          <span
            className={cn(
              "mr-auto flex items-center gap-1 text-xs",
              blockingCount > 0 ? "text-destructive" : WARNING_TEXT,
            )}
          >
            <TriangleAlertIcon className="size-3.5" />
            {[
              blockingCount > 0 && `막힌 문제 ${blockingCount}건`,
              warningCount > 0 && `경고 ${warningCount}건`,
            ]
              .filter(Boolean)
              .join(", ")}
          </span>
        )}
        {job.usesCopiesColumn ? (
          <span className="text-muted-foreground">장수 열 사용</span>
        ) : (
          <>
            <Label htmlFor="print-copies">{job.fromTable ? "줄마다 장수" : "장수"}</Label>
            <Input
              id="print-copies"
              inputMode="numeric"
              className="w-20"
              value={copiesText}
              disabled={busy}
              aria-invalid={!copiesValid}
              onChange={(e) => setCopiesText(e.target.value)}
            />
          </>
        )}
        <Button
          className="min-w-28"
          disabled={!canPrint}
          onClick={() => void print()}
        >
          {busy ? (
            <Loader2Icon className="animate-spin" />
          ) : toFile ? (
            <FileOutputIcon />
          ) : (
            <PrinterIcon />
          )}
          {phase.step === "rendering"
            ? `준비 ${phase.done + 1}/${rows.length}`
            : phase.step === "sending"
              ? toFile
                ? "저장하는 중"
                : "보내는 중"
              : total > 0
                ? `${total}장 ${toFile ? "저장" : "인쇄"}`
                : toFile
                  ? "저장"
                  : "인쇄"}
        </Button>
      </div>
      {!copiesValid && (
        <p className="shrink-0 text-right text-xs text-destructive">장수는 1~{MAX_COPIES}로 넣어 주세요.</p>
      )}
    </div>
  );
}

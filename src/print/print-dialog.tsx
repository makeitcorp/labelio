import * as React from "react";
import { Loader2Icon, PrinterIcon, RefreshCwIcon, TriangleAlertIcon } from "lucide-react";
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
import { renderDocToPng } from "@/editor";
import { useConfirm } from "@/hooks/use-confirm";
import { printLabels, type PrinterProfile } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import type { VarRow } from "@/model/types";
import { applyVars, collectVars } from "@/model/vars";
import { MonoImage } from "@/preview/mono-image";
import { useMonoPreview } from "@/preview/use-mono-preview";
import { useDocStore } from "@/store/doc-store";
import { printWarnings } from "./checks";
import { countIncomplete, parseIntIn } from "./rows";
import { RowsEditor } from "./rows-editor";
import type { StatusState } from "./use-printers";

const CONFIRM_OVER = 20;
const MAX_COPIES = 999;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  printer: PrinterProfile;
  statusState: StatusState;
  onRefreshStatus: () => void;
}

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
          <DialogTitle>인쇄</DialogTitle>
          <DialogDescription>{props.printer.name}(으)로 보냅니다.</DialogDescription>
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
  // 연 순간의 문서로 고정한다. 확인한 미리보기와 다른 것이 인쇄되면 안 된다
  const [doc] = React.useState(() => useDocStore.getState().doc);
  const vars = React.useMemo(() => collectVars(doc), [doc]);
  const [rows, setRows] = React.useState<VarRow[]>(() => {
    const current = useDocStore.getState().previewVars;
    return [Object.fromEntries(vars.map((name) => [name, current?.[name] ?? ""]))];
  });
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

  const activeRow = rows[activeIndex] ?? rows[0];
  const activeDoc = React.useMemo(() => applyVars(doc, activeRow), [doc, activeRow]);
  const preview = useMonoPreview(activeDoc);

  const copies = parseIntIn(copiesText, 1, MAX_COPIES);
  const total = rows.length * (copies ?? 0);
  const busy = phase.step !== "idle";
  const incomplete = countIncomplete(rows, vars);
  const warnings = printWarnings(doc.label, printer, statusState.status);
  if (statusState.error) warnings.unshift(statusState.error);
  if (incomplete > 0) warnings.push(`값이 비어 있는 줄이 ${incomplete}개 있습니다`);

  const print = async () => {
    if (copies === null || running.current) return;
    running.current = true;
    cancelled.current = false;
    locked.current = true;
    setPrintError(null);
    try {
      if (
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
      const pages: string[] = [];
      for (const row of rows) {
        setPhase({ step: "rendering", done: pages.length });
        pages.push(await renderDocToPng(applyVars(doc, row)));
        if (cancelled.current || !alive.current) return;
      }
      locked.current = true;
      setPhase({ step: "sending" });
      const { sent } = await printLabels(printer.id, pages, doc.mono, copies);
      toast.success(`라벨 ${sent}장을 프린터로 보냈습니다`);
      onClose();
    } catch (e) {
      // 일부만 나왔을 수 있어, 몇 장째인지 적힌 문구가 사라지지 않게 자리에 남긴다
      setPrintError(errorMessage(e, "인쇄하지 못했습니다"));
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
          {preview.error ? (
            <p role="alert" className="text-center break-all text-destructive">
              {preview.error}
            </p>
          ) : preview.result ? (
            <MonoImage preview={preview.result} className="h-auto max-h-[min(14rem,25vh)] w-auto max-w-full" />
          ) : (
            <Loader2Icon className="size-5 animate-spin text-muted-foreground" />
          )}
        </div>

        {vars.length > 0 && (
          <RowsEditor
            vars={vars}
            rows={rows}
            onChange={setRows}
            activeIndex={activeIndex}
            onActivate={setActiveIndex}
            disabled={busy}
          />
        )}

        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className="min-w-0 flex-1 truncate">
            프린터 상태:{" "}
            {statusState.loading
              ? "확인하는 중"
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

        {warnings.length > 0 && (
          <ul className="flex flex-col gap-1 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
            {warnings.map((w) => (
              <li key={w} className="flex gap-1.5">
                <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
                {w}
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
        {/* 경고 목록이 스크롤 아래에 가려져 있어도 누르기 전에 알 수 있게 한다 */}
        {warnings.length > 0 && (
          <span className="mr-auto flex items-center gap-1 text-xs text-destructive">
            <TriangleAlertIcon className="size-3.5" />
            경고 {warnings.length}건
          </span>
        )}
        <Label htmlFor="print-copies">{vars.length > 0 ? "줄마다 장수" : "장수"}</Label>
        <Input
          id="print-copies"
          inputMode="numeric"
          className="w-20"
          value={copiesText}
          disabled={busy}
          aria-invalid={copies === null}
          onChange={(e) => setCopiesText(e.target.value)}
        />
        <Button
          className="min-w-28"
          disabled={copies === null || busy || preview.error !== null}
          onClick={() => void print()}
        >
          {busy ? <Loader2Icon className="animate-spin" /> : <PrinterIcon />}
          {phase.step === "rendering"
            ? `준비 ${phase.done + 1}/${rows.length}`
            : phase.step === "sending"
              ? "보내는 중"
              : copies === null
                ? "인쇄"
                : `${total}장 인쇄`}
        </Button>
      </div>
      {copies === null && (
        <p className="shrink-0 text-right text-xs text-destructive">장수는 1~{MAX_COPIES}로 넣어 주세요.</p>
      )}
    </div>
  );
}

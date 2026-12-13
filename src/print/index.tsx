import * as React from "react";
import {
  BluetoothOffIcon,
  CircleCheckIcon,
  CircleHelpIcon,
  FileOutputIcon,
  Loader2Icon,
  PrinterIcon,
  Settings2Icon,
  TriangleAlertIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import type { LabelSize } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { ROLL_CHANGED, rollFit } from "./checks";
import { PrintDialog } from "./print-dialog";
import { PrinterManager } from "./printer-manager";
import { canAskStatus, fileOutput } from "./profile";
import { usePrinters, type StatusState } from "./use-printers";

function StatusIcon({ status, error, loading }: StatusState) {
  if (loading) return <Loader2Icon className="animate-spin" />;
  if (status?.ready) return <CircleCheckIcon className="text-emerald-600 dark:text-emerald-500" />;
  if (status || error) return <TriangleAlertIcon className="text-destructive" />;
  return <CircleHelpIcon />;
}

/** 상단 막대에 들어가는 프린터 선택 + 인쇄 버튼 */
export function PrintControls() {
  const { drivers, printers, selected, select, reload, statusState, refreshStatus } = usePrinters();
  const [managing, setManaging] = React.useState(false);
  const [printing, setPrinting] = React.useState(false);

  // 끼워진 용지가 지금 라벨과 다르면 파일 쪽에 알린다. 저장 여부를 물어야 해서 거기서 처리한다
  const roll = statusState.status;
  const rollKey = roll?.labelWidthDots != null ? `${roll.labelWidthDots}x${roll.labelLengthDots}` : null;
  React.useEffect(() => {
    if (!rollKey) return;
    // 맞는 용지로 돌아온 것도 알려야 묻던 것을 거둘 수 있다
    const fit = rollFit(useDocStore.getState().doc.label, roll);
    window.dispatchEvent(new CustomEvent<LabelSize | null>(ROLL_CHANGED, { detail: fit }));
    // 용지가 바뀔 때만 본다. 사용자가 크기를 고칠 때마다 되돌리지 않는다
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rollKey]);

  const hasStatus = selected !== null && canAskStatus(drivers, selected);
  const toFile = selected && fileOutput(drivers, selected);

  const statusText = statusState.loading
    ? "프린터 상태를 확인하는 중"
    : (statusState.error ?? statusState.status?.message ?? "상태를 아직 모릅니다");

  return (
    <div className="flex items-center gap-1.5">
      {printers.length > 0 && (
        <Select
          value={selected?.id ?? null}
          onValueChange={(id) => id !== null && select(id)}
          items={printers.map((p) => ({ value: p.id, label: p.name }))}
        >
          <SelectTrigger size="sm" className="w-36" aria-label="프린터">
            <SelectValue placeholder="프린터 선택" />
          </SelectTrigger>
          <SelectContent>
            {printers.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}

      {selected && hasStatus && statusState.status?.online === false && (
        <Button
          variant="outline"
          size="sm"
          title={statusText}
          onClick={() => void refreshStatus(selected.id, true)}
        >
          <BluetoothOffIcon />
          연결
        </Button>
      )}

      {selected && hasStatus && statusState.status?.online !== false && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${statusText}. 눌러서 다시 확인`}
                onClick={() => void refreshStatus(selected.id, true)}
              />
            }
          >
            <StatusIcon {...statusState} />
          </TooltipTrigger>
          <TooltipContent side="bottom">{statusText}</TooltipContent>
        </Tooltip>
      )}

      <Button
        variant="ghost"
        size={printers.length > 0 ? "icon-sm" : "sm"}
        aria-label="프린터 관리"
        title="프린터 관리"
        onClick={() => setManaging(true)}
      >
        <Settings2Icon />
        {printers.length === 0 && "프린터 추가"}
      </Button>

      <Button
        size="sm"
        disabled={!selected}
        onClick={() => {
          if (!selected) return;
          if (hasStatus) void refreshStatus(selected.id);
          setPrinting(true);
        }}
      >
        {toFile ? <FileOutputIcon /> : <PrinterIcon />}
        {toFile ? "파일로 저장" : "인쇄"}
      </Button>

      <PrinterManager
        open={managing}
        onOpenChange={setManaging}
        drivers={drivers}
        printers={printers}
        onSaved={async (saved) => {
          await reload();
          // 처음 등록한 프린터는 바로 쓰도록 골라 둔다
          if (!selected) select(saved.id);
        }}
        onDeleted={reload}
      />
      {selected && (
        <PrintDialog
          open={printing}
          onOpenChange={setPrinting}
          printer={selected}
          hasStatus={hasStatus}
          toFile={toFile}
          statusState={statusState}
          onRefreshStatus={() => void refreshStatus(selected.id, true)}
        />
      )}
    </div>
  );
}

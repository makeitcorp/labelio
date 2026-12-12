import * as React from "react";
import {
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
import { PrintDialog } from "./print-dialog";
import { PrinterManager } from "./printer-manager";
import { canAskStatus, writesFile } from "./profile";
import { usePrinters, type StatusState } from "./use-printers";

function StatusIcon({ status, error, loading }: StatusState) {
  if (loading) return <Loader2Icon className="animate-spin" />;
  if (status?.ready) return <CircleCheckIcon />;
  if (status || error) return <TriangleAlertIcon className="text-destructive" />;
  return <CircleHelpIcon />;
}

/** 상단 막대에 들어가는 프린터 선택 + 인쇄 버튼 */
export function PrintControls() {
  const { drivers, printers, selected, select, reload, statusState, refreshStatus } = usePrinters();
  const [managing, setManaging] = React.useState(false);
  const [printing, setPrinting] = React.useState(false);

  const hasStatus = selected !== null && canAskStatus(drivers, selected);
  const toFile = selected !== null && writesFile(drivers, selected);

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

      {selected && hasStatus && (
        <Tooltip>
          <TooltipTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${statusText}. 눌러서 다시 확인`}
                onClick={() => void refreshStatus(selected.id)}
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
          onRefreshStatus={() => void refreshStatus(selected.id)}
        />
      )}
    </div>
  );
}

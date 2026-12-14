import * as React from "react";
import { PencilIcon, PlusIcon, Trash2Icon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useConfirm } from "@/hooks/use-confirm";
import type { DriverList, PrinterProfile } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { platform } from "@/platform";
import { NetworkPrinters } from "./network-printers";
import { PrinterFormView } from "./printer-form";
import { usePrinterStore } from "./printer-store";
import { describeProfile, formFrom, newForm, parseForm, type PrinterForm } from "./profile";

const canSearch = platform.findNetworkPrinters !== undefined;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** 아직 못 읽었으면 null */
  drivers: DriverList | null;
  printers: PrinterProfile[];
  onSaved: (saved: PrinterProfile) => Promise<void>;
  onDeleted: () => Promise<void>;
}

export function PrinterManager({ open, onOpenChange, ...props }: Props) {
  // 확인창은 이 대화상자 바깥에 떠서, 거기를 누르면 바깥 클릭으로 닫혀 버린다
  const locked = React.useRef(false);
  return (
    <Dialog open={open} onOpenChange={(next) => (next || !locked.current) && onOpenChange(next)}>
      <DialogContent className="flex max-h-[calc(100dvh-2rem)] flex-col overflow-hidden sm:max-w-md">
        <DialogHeader>
          <DialogTitle>프린터 관리</DialogTitle>
          <DialogDescription>이름은 정하지 않아도 되고, 나중에 바꿀 수 있습니다.</DialogDescription>
        </DialogHeader>
        <ManagerBody {...props} locked={locked} />
      </DialogContent>
    </Dialog>
  );
}

function ManagerBody({
  drivers,
  printers,
  onSaved,
  onDeleted,
  locked,
}: Omit<Props, "open" | "onOpenChange"> & { locked: React.RefObject<boolean> }) {
  const confirm = useConfirm();
  const loadDrivers = usePrinterStore((s) => s.loadDrivers);
  // null이면 목록, id가 빈 문자열이면 새 프린터
  const [editingId, setEditingId] = React.useState<string | null>(
    printers.length === 0 ? "" : null,
  );
  // 손대기 전에는 null. 등록부가 늦게 와도 그때의 기본값으로 시작한다
  const [draft, setDraft] = React.useState<PrinterForm | null>(null);
  const [busy, setBusy] = React.useState(false);
  // 찾을 수 있는 환경에서는 찾은 목록을 먼저 보이고, 폼은 누를 때만 연다
  const [manual, setManual] = React.useState(!canSearch);

  // 처음에 못 읽었으면 여기서 다시 읽는다
  React.useEffect(() => void loadDrivers(), [loadDrivers]);

  const startEdit = (id: string) => {
    setEditingId(id);
    setDraft(null);
    setManual(!canSearch);
  };

  const editing = printers.find((p) => p.id === editingId);
  const form = draft ?? (drivers && (editing ? formFrom(drivers, editing) : newForm(drivers)));

  const submit = async () => {
    if (busy || editingId === null || !drivers || !form) return;
    setBusy(true);
    try {
      const saved = await platform.savePrinter({ id: editingId, ...parseForm(drivers, form) });
      await onSaved(saved);
      setEditingId(null);
    } catch (err) {
      toast.error(errorMessage(err, "프린터를 저장하지 못했습니다"));
    } finally {
      setBusy(false);
    }
  };

  const addFound = async (profile: PrinterProfile) => {
    if (busy) return;
    setBusy(true);
    try {
      await onSaved(await platform.savePrinter(profile));
      setEditingId(null);
      toast.success(`${profile.name}을(를) 등록했습니다`);
    } catch (err) {
      toast.error(errorMessage(err, "프린터를 저장하지 못했습니다"));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (p: PrinterProfile) => {
    locked.current = true;
    try {
      const ok = await confirm({
        title: "프린터를 삭제할까요?",
        description: `${p.name} 등록 정보를 지웁니다.`,
        confirmText: "삭제",
        destructive: true,
      });
      if (!ok) return;
      await platform.deletePrinter(p.id);
      await onDeleted();
    } catch (err) {
      toast.error(errorMessage(err, "프린터를 삭제하지 못했습니다"));
    } finally {
      locked.current = false;
    }
  };

  if (editingId === null) {
    return (
      <div className="flex min-h-0 flex-col gap-2">
        {printers.length === 0 && (
          <p className="py-4 text-center text-muted-foreground">등록한 프린터가 없습니다.</p>
        )}
        <ul className="flex min-h-0 flex-col overflow-y-auto divide-y divide-border">
          {printers.map((p) => (
            <li key={p.id} className="flex shrink-0 items-center gap-1 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{p.name}</p>
                <p
                  className="truncate text-xs text-muted-foreground"
                  title={describeProfile(drivers, p)}
                >
                  {describeProfile(drivers, p)}
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${p.name} 수정`}
                onClick={() => startEdit(p.id)}
              >
                <PencilIcon />
              </Button>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${p.name} 삭제`}
                onClick={() => void remove(p)}
              >
                <Trash2Icon />
              </Button>
            </li>
          ))}
        </ul>
        <Button variant="outline" onClick={() => startEdit("")}>
          <PlusIcon />
          프린터 추가
        </Button>
      </div>
    );
  }

  if (!drivers || !form) {
    return (
      <div className="flex items-center justify-between gap-2">
        <p className="text-muted-foreground">지원하는 프린터 종류를 읽는 중입니다.</p>
        <Button variant="outline" size="sm" onClick={() => void loadDrivers()}>
          다시 읽기
        </Button>
      </div>
    );
  }

  const back = printers.length > 0 ? () => setEditingId(null) : null;
  if (!editing && !manual) {
    return (
      <div className="flex min-h-0 flex-col gap-3 overflow-y-auto">
        <NetworkPrinters printers={printers} busy={busy} onAdd={(p) => void addFound(p)} />
        <div className="flex shrink-0 justify-end gap-2">
          {back && (
            <Button variant="outline" onClick={back}>
              취소
            </Button>
          )}
          <Button variant="outline" onClick={() => setManual(true)}>
            직접 등록
          </Button>
        </div>
      </div>
    );
  }

  return (
    <PrinterFormView
      drivers={drivers}
      form={form}
      busy={busy}
      onChange={setDraft}
      onSubmit={() => void submit()}
      onCancel={!editing && canSearch ? () => setManual(false) : back}
    />
  );
}

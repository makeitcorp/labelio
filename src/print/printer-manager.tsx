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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useConfirm } from "@/hooks/use-confirm";
import { deletePrinter, savePrinter, type PrinterProfile } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { parsePrinterForm, type PrinterForm } from "./checks";

const DPI_OPTIONS = [203, 300, 600];
const EMPTY: PrinterForm = { name: "", host: "", port: "9100", dpi: 203 };

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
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
          <DialogDescription>네트워크에 연결된 ZPL 프린터(Zebra 등)를 등록합니다.</DialogDescription>
        </DialogHeader>
        <ManagerBody {...props} locked={locked} />
      </DialogContent>
    </Dialog>
  );
}

function ManagerBody({
  printers,
  onSaved,
  onDeleted,
  locked,
}: Omit<Props, "open" | "onOpenChange"> & { locked: React.RefObject<boolean> }) {
  const confirm = useConfirm();
  // null이면 목록, id가 빈 문자열이면 새 프린터
  const [editingId, setEditingId] = React.useState<string | null>(
    printers.length === 0 ? "" : null,
  );
  const [form, setForm] = React.useState<PrinterForm>(EMPTY);
  const [busy, setBusy] = React.useState(false);

  const startEdit = (p: PrinterProfile | null) => {
    setEditingId(p?.id ?? "");
    setForm(p ? { name: p.name, host: p.host, port: String(p.port), dpi: p.dpi } : EMPTY);
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (busy || editingId === null) return;
    setBusy(true);
    try {
      const saved = await savePrinter({
        id: editingId,
        driver: printers.find((p) => p.id === editingId)?.driver ?? "zpl_tcp",
        ...parsePrinterForm(form),
      });
      await onSaved(saved);
      setEditingId(null);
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
      await deletePrinter(p.id);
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
                <p className="truncate text-xs text-muted-foreground">
                  {p.host}:{p.port}, {p.dpi}dpi
                </p>
              </div>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`${p.name} 수정`}
                onClick={() => startEdit(p)}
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
        <Button variant="outline" onClick={() => startEdit(null)}>
          <PlusIcon />
          프린터 추가
        </Button>
      </div>
    );
  }

  const dpiOptions = DPI_OPTIONS.includes(form.dpi) ? DPI_OPTIONS : [form.dpi, ...DPI_OPTIONS];

  return (
    <form className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1 *:shrink-0" onSubmit={submit}>
      <div className="grid gap-1.5">
        <Label htmlFor="printer-name">이름</Label>
        <Input
          id="printer-name"
          value={form.name}
          placeholder="사무실 프린터"
          onChange={(e) => setForm({ ...form, name: e.target.value })}
        />
      </div>
      <div className="grid grid-cols-[1fr_6rem] gap-2">
        <div className="grid gap-1.5">
          <Label htmlFor="printer-host">호스트</Label>
          <Input
            id="printer-host"
            value={form.host}
            placeholder="192.0.2.10"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            onChange={(e) => setForm({ ...form, host: e.target.value })}
          />
        </div>
        <div className="grid gap-1.5">
          <Label htmlFor="printer-port">포트</Label>
          <Input
            id="printer-port"
            inputMode="numeric"
            value={form.port}
            onChange={(e) => setForm({ ...form, port: e.target.value })}
          />
        </div>
      </div>
      <div className="grid gap-1.5">
        <Label htmlFor="printer-dpi">해상도</Label>
        <Select
          value={form.dpi}
          onValueChange={(dpi) => dpi !== null && setForm({ ...form, dpi })}
          items={dpiOptions.map((d) => ({ value: d, label: `${d}dpi` }))}
        >
          <SelectTrigger id="printer-dpi" className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {dpiOptions.map((d) => (
              <SelectItem key={d} value={d}>
                {d}dpi
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex justify-end gap-2">
        {printers.length > 0 && (
          <Button type="button" variant="outline" onClick={() => setEditingId(null)}>
            취소
          </Button>
        )}
        <Button type="submit" disabled={busy}>
          저장
        </Button>
      </div>
    </form>
  );
}

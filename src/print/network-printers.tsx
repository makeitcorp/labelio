import * as React from "react";
import { Loader2Icon, PlusIcon, RefreshCwIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { FoundPrinter, PrinterProfile } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { platform } from "@/platform";
import { profileFromFound } from "./profile";

/** 네트워크에서 저절로 찾은 프린터. 누르면 묻지 않고 등록한다 */
export function NetworkPrinters({
  printers,
  busy,
  onAdd,
}: {
  printers: PrinterProfile[];
  busy: boolean;
  onAdd: (profile: PrinterProfile) => void;
}) {
  const [found, setFound] = React.useState<FoundPrinter[]>([]);
  const [error, setError] = React.useState<string | null>(null);
  const [searching, setSearching] = React.useState(true);

  const search = React.useCallback(async () => {
    if (!platform.findNetworkPrinters) return;
    setSearching(true);
    setError(null);
    try {
      setFound(await platform.findNetworkPrinters());
    } catch (e) {
      setError(errorMessage(e, "네트워크에서 프린터를 찾지 못했습니다"));
    } finally {
      setSearching(false);
    }
  }, []);
  React.useEffect(() => void search(), [search]);

  if (!platform.findNetworkPrinters) return null;
  return (
    <section className="flex shrink-0 flex-col gap-1.5">
      <div className="flex items-center justify-between">
        <h3 className="font-medium">네트워크 프린터</h3>
        <Button type="button" variant="ghost" size="xs" disabled={searching} onClick={() => void search()}>
          {searching ? <Loader2Icon className="animate-spin" /> : <RefreshCwIcon />}
          {searching ? "찾는 중" : "다시 찾기"}
        </Button>
      </div>
      {found.map((f) => {
        const added = printers.some((p) => p.transport.host === f.host);
        return (
          <Button
            key={f.host}
            type="button"
            variant="outline"
            className="justify-between"
            disabled={busy || added}
            onClick={() => onAdd(profileFromFound(f, printers.map((p) => p.name)))}
          >
            <span className="truncate">
              {f.model} <span className="text-muted-foreground">{f.host}</span>
            </span>
            {added ? "등록됨" : <PlusIcon />}
          </Button>
        );
      })}
      {!searching && found.length === 0 && (
        <p className="text-xs text-muted-foreground">
          {error ?? "찾은 지브라 프린터가 없습니다. 「직접 등록」에서 주소를 넣거나 블루투스 프린터를 추가할 수 있습니다."}
        </p>
      )}
    </section>
  );
}

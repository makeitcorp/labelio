import * as React from "react";
import { toast } from "sonner";
import {
  listPrinters,
  printerStatus,
  type PrinterProfile,
  type PrinterStatus,
} from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";

const SELECTED_KEY = "labelio.printerId";

export interface StatusState {
  status: PrinterStatus | null;
  error: string | null;
  loading: boolean;
}

const IDLE: StatusState = { status: null, error: null, loading: false };

/** 프린터 목록·선택·상태. 상태는 프린터를 고를 때와 refreshStatus를 부를 때만 묻는다 */
export function usePrinters() {
  const [printers, setPrinters] = React.useState<PrinterProfile[]>([]);
  const [selectedId, setSelectedId] = React.useState<string | null>(() =>
    localStorage.getItem(SELECTED_KEY),
  );
  const [statusState, setStatusState] = React.useState<StatusState>(IDLE);
  const generation = React.useRef(0);

  const reload = React.useCallback(async () => {
    try {
      setPrinters(await listPrinters());
    } catch (e) {
      toast.error(errorMessage(e, "프린터 목록을 읽지 못했습니다"));
    }
  }, []);

  React.useEffect(() => {
    void reload();
  }, [reload]);

  const select = React.useCallback((id: string) => {
    localStorage.setItem(SELECTED_KEY, id);
    setSelectedId(id);
  }, []);

  const selected = printers.find((p) => p.id === selectedId) ?? null;

  const refreshStatus = React.useCallback(async (id: string | null) => {
    // 프린터를 바꾼 뒤에 온 이전 프린터의 응답은 버린다
    const mine = ++generation.current;
    if (!id) {
      setStatusState(IDLE);
      return;
    }
    setStatusState({ status: null, error: null, loading: true });
    let next: StatusState;
    try {
      next = { status: await printerStatus(id), error: null, loading: false };
    } catch (e) {
      next = {
        status: null,
        error: errorMessage(e, "프린터 상태를 읽지 못했습니다"),
        loading: false,
      };
    }
    if (mine === generation.current) setStatusState(next);
  }, []);

  // 주소를 고쳤을 때도 새 주소로 다시 묻는다
  const id = selected?.id ?? null;
  const host = selected?.host;
  const port = selected?.port;
  React.useEffect(() => {
    void refreshStatus(id);
  }, [id, host, port, refreshStatus]);

  return { printers, selected, select, reload, statusState, refreshStatus };
}

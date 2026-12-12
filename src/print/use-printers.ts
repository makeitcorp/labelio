import * as React from "react";
import type { PrinterStatus } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { platform } from "@/platform";
import { selectedPrinter, usePrinterStore } from "./printer-store";
import { canAskStatus } from "./profile";

export interface StatusState {
  status: PrinterStatus | null;
  error: string | null;
  loading: boolean;
}

const IDLE: StatusState = { status: null, error: null, loading: false };

/** 프린터 목록·선택·상태. 상태는 프린터를 고를 때와 refreshStatus를 부를 때만 묻는다 */
export function usePrinters() {
  const { drivers, printers, select, reload, loadDrivers } = usePrinterStore();
  const selected = usePrinterStore(selectedPrinter);
  const [statusState, setStatusState] = React.useState<StatusState>(IDLE);
  const generation = React.useRef(0);

  React.useEffect(() => {
    void reload();
    void loadDrivers();
  }, [reload, loadDrivers]);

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
      next = { status: await platform.printerStatus(id), error: null, loading: false };
    } catch (e) {
      next = {
        status: null,
        error: errorMessage(e, "프린터 상태를 읽지 못했습니다"),
        loading: false,
      };
    }
    if (mine === generation.current) setStatusState(next);
  }, []);

  // 언어나 주소를 고쳤을 때도 다시 묻는다. 물을 수 없는 조합이면 이전 상태를 지운다
  const askId = selected && canAskStatus(drivers, selected) ? selected.id : null;
  const route = selected && JSON.stringify([selected.language, selected.transport]);
  React.useEffect(() => {
    void refreshStatus(askId);
  }, [askId, route, refreshStatus]);

  return { drivers, printers, selected, select, reload, statusState, refreshStatus };
}

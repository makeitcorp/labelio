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

const BLUETOOTH_WATCH_MS = 4000;
/** 물을 때마다 새로 연결하므로, 같은 프린터를 쓰는 다른 컴퓨터를 막지 않게 뜸하게 묻는다 */
const NETWORK_WATCH_MS = 20_000;
const IDLE: StatusState = { status: null, error: null, loading: false };

/** 프린터 목록·선택·상태. paused인 동안에는 상태를 저절로 묻지 않는다 */
export function usePrinters(paused: boolean) {
  const { drivers, printers, select, reload, loadDrivers } = usePrinterStore();
  const selected = usePrinterStore(selectedPrinter);
  const [statusState, setStatusState] = React.useState<StatusState>(IDLE);
  const generation = React.useRef(0);

  React.useEffect(() => {
    void reload();
    void loadDrivers();
  }, [reload, loadDrivers]);

  const refreshStatus = React.useCallback(async (id: string | null, ask = false, quiet = false) => {
    // 프린터를 바꾼 뒤에 온 이전 프린터의 응답은 버린다
    const mine = ++generation.current;
    if (!id) {
      setStatusState(IDLE);
      return;
    }
    // 저절로 다시 물을 때는 보이던 값을 그대로 둔다
    if (!quiet) setStatusState({ status: null, error: null, loading: true });
    let next: StatusState;
    try {
      next = { status: await platform.printerStatus(id, ask), error: null, loading: false };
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

  // 용지를 바꿔 끼우거나 프린터를 켜고 끄면 저절로 알아본다.
  // 블루투스는 붙어 있는 동안에만 묻는다. 끊긴 프린터를 다시 붙이는 것은 사용자가 정한다
  const network = selected?.transport.kind === "tcp";
  const bluetooth = selected?.language === "niimbot" && statusState.status?.online === true;
  const watching = askId !== null && !paused && (network || bluetooth);
  React.useEffect(() => {
    if (!watching) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refreshStatus(askId, false, true);
    }, network ? NETWORK_WATCH_MS : BLUETOOTH_WATCH_MS);
    return () => clearInterval(timer);
  }, [watching, network, askId, refreshStatus]);

  return { drivers, printers, selected, select, reload, statusState, refreshStatus };
}

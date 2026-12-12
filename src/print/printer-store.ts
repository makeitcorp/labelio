// 등록한 프린터와 등록부. 위 막대와 미리보기가 같은 선택을 본다
import { toast } from "sonner";
import { create } from "zustand";
import type { DriverList, PrinterProfile } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { platform } from "@/platform";
import { readProfiles } from "./profile";

const SELECTED_KEY = "labelio.printerId";

function savedId(): string | null {
  try {
    return localStorage.getItem(SELECTED_KEY);
  } catch {
    return null;
  }
}

interface PrinterState {
  /** 아직 못 읽었으면 null */
  drivers: DriverList | null;
  printers: PrinterProfile[];
  /** 지운 프린터를 가리킬 수 있다. selectedPrinter로 읽는다 */
  selectedId: string | null;
  select: (id: string) => void;
  reload: () => Promise<void>;
  loadDrivers: () => Promise<void>;
}

export const usePrinterStore = create<PrinterState>((set, get) => ({
  drivers: null,
  printers: [],
  selectedId: savedId(),
  select: (id) => {
    set({ selectedId: id });
    try {
      localStorage.setItem(SELECTED_KEY, id);
    } catch {
      // 다음 실행에 기억하지 못할 뿐 지금 쓰는 데는 문제없다
    }
  },
  reload: async () => {
    try {
      set({ printers: readProfiles(await platform.listPrinters()) });
    } catch (e) {
      toast.error(errorMessage(e, "프린터 목록을 읽지 못했습니다"));
    }
  },
  loadDrivers: async () => {
    if (get().drivers) return;
    try {
      set({ drivers: await platform.listDrivers() });
    } catch (e) {
      toast.error(errorMessage(e, "지원하는 프린터 종류를 읽지 못했습니다"));
    }
  },
}));

export const selectedPrinter = (s: PrinterState): PrinterProfile | null =>
  s.printers.find((p) => p.id === s.selectedId) ?? null;

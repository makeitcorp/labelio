import * as React from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useDocStore } from "@/store/doc-store";
import { SELECTION_ACTIONS } from "./selection-actions";

export interface MenuPoint {
  clientX: number;
  clientY: number;
}

/** 요소를 길게 눌렀을 때 손가락 자리에 뜨는 메뉴 */
export function ElementMenu({ at, onClose }: { at: MenuPoint | null; onClose: () => void }) {
  const doc = useDocStore((s) => s.doc);
  const selectedIds = useDocStore((s) => s.selectedIds);
  // 닫히는 동안에도 제자리에서 사라지도록 마지막 위치를 남긴다
  const [last, setLast] = React.useState<MenuPoint>({ clientX: 0, clientY: 0 });
  if (at && at !== last) setLast(at);

  // 메뉴는 손가락을 떼기 전에 뜬다. 그 손가락을 떼는 동작이 바깥 누르기로 처리되면 바로 닫힌다
  const holding = React.useRef(false);
  React.useEffect(() => {
    if (!at) return;
    holding.current = true;
    let timer: ReturnType<typeof setTimeout>;
    const release = () => {
      timer = setTimeout(() => {
        holding.current = false;
      }, 100);
    };
    window.addEventListener("pointerup", release, true);
    window.addEventListener("pointercancel", release, true);
    return () => {
      clearTimeout(timer);
      holding.current = false;
      window.removeEventListener("pointerup", release, true);
      window.removeEventListener("pointercancel", release, true);
    };
  }, [at]);

  return (
    <DropdownMenu
      open={at !== null}
      onOpenChange={(open) => {
        if (!open && !holding.current) onClose();
      }}
    >
      <DropdownMenuTrigger
        nativeButton={false}
        tabIndex={-1}
        aria-hidden
        render={
          <span
            className="pointer-events-none fixed size-0"
            style={{ left: last.clientX, top: last.clientY }}
          />
        }
      />
      <DropdownMenuContent className="w-40" sideOffset={12}>
        {SELECTION_ACTIONS.map(({ id, label, icon: Icon, destructive, run, isEnabled }) => (
          <DropdownMenuItem
            key={id}
            variant={destructive ? "destructive" : "default"}
            disabled={!isEnabled(doc, selectedIds)}
            onClick={run}
          >
            <Icon />
            {label}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

import { useDocStore } from "@/store/doc-store";
import { IconButton } from "./icon-button";
import { SELECTION_ACTIONS } from "./selection-actions";

/**
 * 좁은 화면에서 선택한 요소에 바로 쓰는 동작 줄.
 * 고를 때마다 나타났다 사라지면 캔버스 크기가 바뀌어 누르던 요소가 움직이므로 늘 자리를 차지한다
 */
export function SelectionBar() {
  const doc = useDocStore((s) => s.doc);
  const selectedIds = useDocStore((s) => s.selectedIds);
  return (
    <div
      role="group"
      aria-label="선택한 요소"
      className="flex shrink-0 items-center justify-center gap-1 border-t bg-background p-1 max-md:justify-around"
    >
      {SELECTION_ACTIONS.map((action) => (
        <IconButton
          key={action.id}
          icon={action.icon}
          label={action.label}
          side="top"
          size="icon"
          disabled={!action.isEnabled(doc, selectedIds)}
          onClick={action.run}
        />
      ))}
    </div>
  );
}

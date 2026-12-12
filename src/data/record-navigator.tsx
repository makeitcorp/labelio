import * as React from "react";
import { ChevronLeftIcon, ChevronRightIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useDataStore } from "@/store/data-store";
import { useDocStore } from "@/store/doc-store";
import { previewRowOf, sameRow } from "./preview-row";

/** 표에서 보고 있는 행의 값을 캔버스와 미리보기에 채운다 */
function useSyncPreviewVars() {
  const doc = useDocStore((s) => s.doc);
  const table = useDataStore((s) => s.table);
  const currentRow = useDataStore((s) => s.currentRow);
  const synced = React.useRef(false);

  React.useEffect(() => {
    // 표가 없을 때는 사용자가 직접 넣은 미리보기 값을 건드리지 않는다
    if (!table && !synced.current) return;
    synced.current = table !== null;
    const next = table && currentRow !== null ? previewRowOf(doc, table, currentRow) : null;
    const { previewVars, setPreviewVars } = useDocStore.getState();
    // 요소를 끌 때마다 문서가 바뀐다. 값이 같으면 다시 그리게 하지 않는다
    if (!sameRow(previewVars, next)) setPreviewVars(next);
  }, [doc, table, currentRow]);
}

/** 미리보기 영역에 들어가는 행 넘기기 (◀ 3 / 120 ▶). 표가 없으면 아무것도 그리지 않는다 */
export function RecordNavigator() {
  useSyncPreviewVars();
  const table = useDataStore((s) => s.table);
  const currentRow = useDataStore((s) => s.currentRow);
  const isChecked = useDataStore((s) => s.currentRow !== null && s.checked[s.currentRow]);
  const setCurrentRow = useDataStore((s) => s.setCurrentRow);
  if (!table) return null;

  const total = table.rows.length;
  const index = currentRow ?? -1;
  return (
    <div className="flex items-center justify-between gap-1" role="group" aria-label="데이터 행 넘기기">
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="이전 행"
        disabled={index <= 0}
        onClick={() => setCurrentRow(index - 1)}
      >
        <ChevronLeftIcon />
      </Button>
      <span className={cn("text-xs tabular-nums", !isChecked && "text-muted-foreground opacity-60")}>
        {index + 1} / {total}
        {index >= 0 && !isChecked && " (인쇄 안 함)"}
      </span>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="다음 행"
        disabled={index >= total - 1}
        onClick={() => setCurrentRow(index + 1)}
      >
        <ChevronRightIcon />
      </Button>
    </div>
  );
}

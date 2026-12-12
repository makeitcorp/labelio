import * as React from "react";
import { SheetIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useDataStore } from "@/store/data-store";
import { DataDialog } from "./data-dialog";

export { RecordNavigator } from "./record-navigator";

/** 상단 막대에 들어가는 「데이터」 버튼. 누르면 데이터 대화상자가 열린다 */
export function DataControls() {
  const rowCount = useDataStore((s) => s.table?.rows.length ?? null);
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
        <SheetIcon />
        데이터
        {rowCount !== null && (
          <span className="text-muted-foreground tabular-nums">{rowCount.toLocaleString()}행</span>
        )}
      </Button>
      <DataDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

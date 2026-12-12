import * as React from "react";
import {
  ClipboardPasteIcon,
  FileSpreadsheetIcon,
  HashIcon,
  Loader2Icon,
  Table2Icon,
  Trash2Icon,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useConfirm } from "@/hooks/use-confirm";
import { errorMessage } from "@/lib/error-message";
import { buildRows, totalLabels } from "@/model/data";
import { collectVars } from "@/model/vars";
import { platform } from "@/platform";
import { checkedIndexes, useDataStore } from "@/store/data-store";
import { useDocStore } from "@/store/doc-store";
import { ColumnLinks } from "./column-links";
import { DataTableView } from "./data-table-view";
import { FileSettings } from "./file-settings";
import { PastePanel, RangePanel } from "./input-panels";
import { loadFile, replaceTable, useSourceStore } from "./source-store";
import { fillColumn, hasHandInput, isEditable, manualTable } from "./table";

const { tableFiles } = platform.capabilities;

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function DataDialog({ open, onOpenChange }: Props) {
  // 확인창은 이 대화상자 바깥에 떠서, 거기를 누르면 바깥 클릭으로 닫혀 버린다
  const locked = React.useRef(false);
  return (
    <Dialog open={open} onOpenChange={(next) => (next || !locked.current) && onOpenChange(next)}>
      <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-[52rem] flex-col overflow-hidden sm:max-w-5xl">
        <DialogHeader>
          <DialogTitle>데이터</DialogTitle>
          <DialogDescription>
            한 행이 라벨 한 장입니다. 표 내용은 양식 파일에 저장되지 않습니다.
          </DialogDescription>
        </DialogHeader>
        <DataBody locked={locked} onClose={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function DataBody({
  locked,
  onClose,
}: {
  locked: React.RefObject<boolean>;
  onClose: () => void;
}) {
  const confirm = useConfirm();
  const table = useDataStore((s) => s.table);
  const version = useSourceStore((s) => s.version);
  const doc = useDocStore((s) => s.doc);
  const vars = React.useMemo(() => collectVars(doc), [doc]);
  const [panel, setPanel] = React.useState<"paste" | "range" | null>(null);
  const [opening, setOpening] = React.useState(false);

  const confirmLoss = async (title: string) => {
    locked.current = true;
    try {
      return await confirm({
        title,
        description: "표에 직접 넣은 값이 사라집니다. 되돌릴 수 없습니다.",
        confirmText: "계속",
        destructive: true,
      });
    } finally {
      locked.current = false;
    }
  };
  const mayReplace = async () =>
    !hasHandInput(useDataStore.getState().table) || (await confirmLoss("지금 표를 바꿀까요?"));

  const openFile = async () => {
    setOpening(true);
    try {
      const path = await platform.pickTableFile();
      if (!path || !(await mayReplace())) return;
      await loadFile(path, {});
      setPanel(null);
    } catch (e) {
      toast.error(errorMessage(e, "파일을 읽지 못했습니다"));
    } finally {
      setOpening(false);
    }
  };

  const startManual = async () => {
    if (!(await mayReplace())) return;
    // 미리보기 칸에 넣어 둔 값이 있으면 첫 행으로 이어 쓴다
    const values = useDataStore.getState().table ? null : useDocStore.getState().previewVars;
    replaceTable(manualTable(vars, values));
    setPanel(null);
  };

  const clear = async () => {
    if (hasHandInput(table) && !(await confirmLoss("표를 비울까요?"))) return;
    replaceTable(null);
    setPanel(null);
  };

  // 파일 표는 고치지 않으므로 번호 범위는 새 표에 채운다
  const rangeBase = table && isEditable(table) ? table : manualTable(vars, null);
  const applyRange = async (column: string, values: string[]) => {
    const dropsRows = hasHandInput(table) && rangeBase.rows.length > values.length;
    if (dropsRows && !(await confirmLoss(`${values.length}행만 남길까요?`))) return;
    replaceTable({ ...fillColumn(rangeBase, column, values), sourceName: "번호 범위" });
    setPanel(null);
  };

  return (
    <>
      <div className="flex shrink-0 flex-wrap items-center gap-2">
        {tableFiles && (
          <Button variant="outline" size="sm" disabled={opening} onClick={() => void openFile()}>
            {opening ? <Loader2Icon className="animate-spin" /> : <FileSpreadsheetIcon />}
            파일 열기
          </Button>
        )}
        <Button
          variant={panel === "paste" ? "secondary" : "outline"}
          size="sm"
          disabled={opening}
          onClick={() => setPanel("paste")}
        >
          <ClipboardPasteIcon />
          붙여넣기
        </Button>
        <Button variant="outline" size="sm" disabled={opening} onClick={() => void startManual()}>
          <Table2Icon />
          직접 입력
        </Button>
        <Button
          variant={panel === "range" ? "secondary" : "outline"}
          size="sm"
          disabled={opening}
          onClick={() => setPanel("range")}
        >
          <HashIcon />
          번호 범위
        </Button>
        {table && (
          <>
            <span
              className="ml-auto max-w-60 truncate text-xs text-muted-foreground"
              title={table.sourceName}
            >
              {table.sourceName}
            </span>
            <Button variant="ghost" size="sm" disabled={opening} onClick={() => void clear()}>
              <Trash2Icon />표 비우기
            </Button>
          </>
        )}
      </div>

      <div className="flex min-h-0 flex-1 gap-4">
        {panel === "paste" ? (
          <PastePanel
            vars={vars}
            onCancel={() => setPanel(null)}
            onApply={async ({ columns, rows }) => {
              if (!(await mayReplace())) return;
              replaceTable({ columns, rows, sourceName: "붙여넣기" });
              setPanel(null);
            }}
          />
        ) : panel === "range" ? (
          <RangePanel
            columns={rangeBase.columns}
            onCancel={() => setPanel(null)}
            onApply={(column, values) => void applyRange(column, values)}
          />
        ) : table ? (
          <>
            <div className="-ml-1 flex w-60 shrink-0 flex-col gap-4 overflow-y-auto px-1 pb-1 *:shrink-0">
              <FileSettings />
              <ColumnLinks table={table} />
            </div>
            <DataTableView key={version} table={table} />
          </>
        ) : (
          <p className="m-auto text-center text-muted-foreground">
            {tableFiles
              ? "CSV나 엑셀 파일을 열거나, 표를 붙여넣거나, 직접 입력하세요."
              : "엑셀이나 다른 곳에서 복사한 표를 붙여넣거나, 직접 입력하세요."}
          </p>
        )}
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 border-t border-border pt-4">
        <Summary />
        <Button onClick={onClose}>닫기</Button>
      </div>
    </>
  );
}

/** 지금 설정으로 몇 장이 나올지 */
function Summary() {
  const table = useDataStore((s) => s.table);
  const checked = useDataStore((s) => s.checked);
  const doc = useDocStore((s) => s.doc);
  const text = React.useMemo(() => {
    if (!table) return "";
    const picked = checkedIndexes(checked);
    const { rows, problems } = buildRows(table, picked, collectVars(doc), doc.merge);
    return [
      `${table.rows.length}행 중 ${picked.length}행 선택`,
      `라벨 ${totalLabels(rows)}장`,
      ...(problems.length > 0 ? [`장수를 읽을 수 없는 행 ${problems.length}개`] : []),
    ].join(", ");
  }, [table, checked, doc]);
  return <span className="text-xs text-muted-foreground">{text}</span>;
}

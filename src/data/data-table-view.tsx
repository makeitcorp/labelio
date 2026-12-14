import * as React from "react";
import { ChevronLeftIcon, ChevronRightIcon, HashIcon, PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import type { DataTable } from "@/model/data";
import { useDataStore } from "@/store/data-store";
import { editTable } from "./source-store";
import { addRow, isEditable, MAX_TABLE_ROWS, removeRow, searchRows, setCell } from "./table";

const PAGE_SIZE = 50;

interface Props {
  table: DataTable;
  /** 있으면 열 머리글에 「번호로 채우기」가 나온다 */
  onFillColumn?: (column: string) => void;
}

export function DataTableView({ table, onFillColumn }: Props) {
  const checked = useDataStore((s) => s.checked);
  const currentRow = useDataStore((s) => s.currentRow);
  const setChecked = useDataStore((s) => s.setChecked);
  const setCurrentRow = useDataStore((s) => s.setCurrentRow);
  const editable = isEditable(table);

  const [query, setQuery] = React.useState("");
  const deferredQuery = React.useDeferredValue(query);
  const rowCount = table.rows.length;
  // 검색한 채로 칸을 고치는 도중에 그 행이 사라지지 않게, 검색어나 행 수가 바뀔 때만 다시 찾는다
  const visible = React.useMemo(
    () => searchRows(useDataStore.getState().table?.rows ?? [], deferredQuery),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deferredQuery, rowCount],
  );

  const [wantedPage, setPage] = React.useState(() => Math.floor((currentRow ?? 0) / PAGE_SIZE));
  const pageCount = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const page = Math.min(wantedPage, pageCount - 1);
  const pageRows = visible.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);

  const checkedVisible = visible.reduce((n, i) => n + (checked[i] ? 1 : 0), 0);
  const allChecked = visible.length > 0 && checkedVisible === visible.length;

  const toggleVisible = (value: boolean) => {
    const targets = new Set(visible);
    useDataStore.setState((s) => ({ checked: s.checked.map((c, i) => (targets.has(i) ? value : c)) }));
  };

  const append = () => {
    editTable(
      addRow,
      (c) => [...c, true],
      () => rowCount,
    );
    // 빈 행은 검색에 걸리지 않으므로 검색을 풀고 마지막 쪽으로 간다
    setQuery("");
    setPage(Math.floor(rowCount / PAGE_SIZE));
  };

  const remove = (row: number) =>
    editTable(
      (t) => removeRow(t, row),
      (c) => c.filter((_, i) => i !== row),
      (current) => {
        if (current === null || rowCount <= 1) return null;
        return current > row || current === rowCount - 1 ? current - 1 : current;
      },
    );

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
      <div className="flex shrink-0 items-center gap-2">
        <Input
          aria-label="표에서 찾기"
          placeholder="표에서 찾기"
          className="h-7 w-48"
          value={query}
          onChange={(e) => {
            setQuery(e.target.value);
            setPage(0);
          }}
        />
        {deferredQuery.trim() && (
          <span className="text-xs text-muted-foreground">{visible.length}행 찾음</span>
        )}
        {editable && (
          <Button
            variant="outline"
            size="sm"
            className="ml-auto"
            disabled={rowCount >= MAX_TABLE_ROWS}
            onClick={append}
          >
            <PlusIcon />행 추가
          </Button>
        )}
      </div>

      <div className="min-h-24 flex-1 overflow-auto rounded-md border border-border">
        <table className="min-w-full border-collapse text-xs">
          <thead className="sticky top-0 z-10 bg-muted">
            <tr>
              <th className="w-8 px-2 py-1.5">
                <Checkbox
                  aria-label={deferredQuery.trim() ? "찾은 행 모두 선택" : "모든 행 선택"}
                  checked={allChecked}
                  indeterminate={checkedVisible > 0 && !allChecked}
                  onCheckedChange={toggleVisible}
                />
              </th>
              <th className="w-10 px-2 py-1.5 text-right font-medium">행</th>
              {table.columns.map((name) => (
                <th
                  key={name}
                  title={name}
                  className="max-w-60 min-w-24 px-2 py-1 text-left font-medium"
                >
                  <span className="flex items-center gap-1">
                    <span className="truncate">{name}</span>
                    {editable && onFillColumn && (
                      <Button
                        variant="ghost"
                        size="xs"
                        className="ml-auto shrink-0 font-normal text-muted-foreground"
                        aria-label={`${name} 열을 번호로 채우기`}
                        title="001, 002처럼 이어지는 번호로 채우기"
                        onClick={() => onFillColumn(name)}
                      >
                        <HashIcon />
                        번호 채우기
                      </Button>
                    )}
                  </span>
                </th>
              ))}
              {editable && <th className="w-8" />}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((i) => (
              <Row
                key={i}
                index={i}
                cells={table.rows[i]}
                columns={table.columns}
                checked={checked[i]}
                current={i === currentRow}
                onCheck={setChecked}
                onSelect={setCurrentRow}
                onRemove={editable ? remove : undefined}
              />
            ))}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className="p-6 text-center text-xs text-muted-foreground">
            {rowCount === 0 ? "행이 없습니다." : "찾는 값이 있는 행이 없습니다."}
          </p>
        )}
      </div>

      {pageCount > 1 && (
        <div className="flex shrink-0 items-center justify-center gap-2 text-xs tabular-nums">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="이전 쪽"
            disabled={page === 0}
            onClick={() => setPage(page - 1)}
          >
            <ChevronLeftIcon />
          </Button>
          {page + 1} / {pageCount}쪽
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="다음 쪽"
            disabled={page === pageCount - 1}
            onClick={() => setPage(page + 1)}
          >
            <ChevronRightIcon />
          </Button>
        </div>
      )}
    </div>
  );
}

interface RowProps {
  index: number;
  cells: string[] | undefined;
  columns: string[];
  checked: boolean;
  current: boolean;
  onCheck: (index: number, value: boolean) => void;
  onSelect: (index: number) => void;
  /** 있으면 고칠 수 있는 표 */
  onRemove?: (index: number) => void;
}

function Row({ index, cells, columns, checked, current, onCheck, onSelect, onRemove }: RowProps) {
  // 행을 지운 직후에는 검색 결과가 한 박자 늦을 수 있다
  if (!cells) return null;
  return (
    <tr
      className={cn("border-t border-border", current && "bg-accent", !checked && "opacity-60")}
      onClick={() => onSelect(index)}
      onFocus={() => onSelect(index)}
    >
      <td className="px-2 py-1" onClick={(e) => e.stopPropagation()}>
        <Checkbox
          aria-label={`${index + 1}행 인쇄`}
          checked={checked}
          onCheckedChange={(v) => onCheck(index, v)}
        />
      </td>
      <td className="px-2 text-right text-muted-foreground tabular-nums">
        <button type="button" aria-label={`${index + 1}행 보기`} aria-current={current}>
          {index + 1}
        </button>
      </td>
      {cells.map((cell, c) =>
        onRemove ? (
          <td key={c} className="min-w-28 p-1">
            {/* 한 줄 입력칸은 값 안의 줄바꿈을 지워 버린다 */}
            <Textarea
              rows={cell.split("\n").length}
              className="min-h-7 resize-none bg-background px-2 py-1 md:text-xs"
              aria-label={`${index + 1}행 ${columns[c]}`}
              value={cell}
              onChange={(e) => {
                const { value } = e.target;
                editTable((t) => setCell(t, index, c, value));
              }}
            />
          </td>
        ) : (
          <td key={c} title={cell} className="max-w-60 truncate px-2 py-1.5">
            {cell}
          </td>
        ),
      )}
      {onRemove && (
        <td className="p-1">
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`${index + 1}행 삭제`}
            onClick={(e) => {
              e.stopPropagation();
              onRemove(index);
            }}
          >
            <XIcon />
          </Button>
        </td>
      )}
    </tr>
  );
}

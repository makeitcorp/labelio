import * as React from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { resolveColumns, type DataTable } from "@/model/data";
import type { LabelDoc } from "@/model/types";
import { collectVars, elementVars } from "@/model/vars";
import { checkedIndexes, useDataStore } from "@/store/data-store";
import { useDocStore } from "@/store/doc-store";
import { SimpleSelect } from "./simple-select";
import { editTable } from "./source-store";
import { addColumn, isEditable } from "./table";

const COPIES = "장수";
const NONE = "none";

/** 장수 열로 쓸 만한 이름. 앞에 있을수록 먼저 권한다 */
const COPIES_NAMES = [COPIES, "수량", "매수", "copies", "qty"];

/** 이름으로 보아 장수가 들어 있을 만한 열. 없으면 null */
export function suggestCopiesColumn(columns: string[]): string | null {
  for (const name of COPIES_NAMES) {
    const found = columns.find((c) => c.trim().toLowerCase() === name);
    if (found !== undefined) return found;
  }
  return null;
}

const TYPE_NAMES: Record<string, string> = { text: "글자", qr: "QR", barcode: "바코드" };

/** 변수가 라벨의 어디에 쓰이는지. 예: "글자, QR" */
export function varUsage(doc: LabelDoc, name: string): string {
  const kinds: string[] = [];
  for (const el of doc.elements) {
    const kind = TYPE_NAMES[el.type];
    if (kind && elementVars(el).includes(name) && !kinds.includes(kind)) kinds.push(kind);
  }
  return kinds.join(", ");
}

/** 변수 이름표. 캔버스의 이름표와 같은 색을 쓴다 */
export function VarChip({ name }: { name: string }) {
  return (
    <span
      className="max-w-full truncate rounded bg-primary/10 px-1.5 py-0.5 text-xs font-medium text-primary"
      title={name}
    >
      {name}
    </span>
  );
}

/** 변수마다 어느 열의 값을 쓸지, 장수를 어느 열에서 읽을지 */
export function ColumnLinks({ table }: { table: DataTable }) {
  const doc = useDocStore((s) => s.doc);
  const setMerge = useDocStore((s) => s.setMerge);
  const vars = React.useMemo(() => collectVars(doc), [doc]);
  const { merge } = doc;
  const { columns } = table;
  const linked = resolveColumns(vars, columns, merge);
  const editable = isEditable(table);
  // 지금 값이 어떻게 들어가는지 보여 줄 행. 고른 행이 없으면 첫 행
  const checked = useDataStore((s) => s.checked);
  const sample = table.rows[checkedIndexes(checked)[0] ?? 0];

  // 열 이름은 무엇이든 될 수 있어 번호로 고른다
  const options = columns.map((name, i) => ({ value: String(i), label: name }));
  const columnOf = merge?.columnOf ?? {};
  const copiesColumn = merge?.copiesColumn;
  const copiesMissing = copiesColumn !== undefined && !columns.includes(copiesColumn);

  const suggested = copiesColumn === undefined ? suggestCopiesColumn(columns) : null;
  // 아직 아무 데도 안 쓰인 열. 연결 안 된 변수에 바로 권한다
  const taken = new Set<string | null | undefined>([...Object.values(linked), copiesColumn, suggested]);
  const freeColumns = columns.filter((c) => !taken.has(c)).slice(0, 3);
  const link = (name: string, column: string) =>
    setMerge({ ...merge, columnOf: { ...columnOf, [name]: column } });

  const addCopiesColumn = () => {
    editTable((t) => addColumn(t, COPIES));
    setMerge({ columnOf, copiesColumn: COPIES });
  };

  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">변수</h3>
      <p className="text-xs text-muted-foreground">
        라벨의 변수마다 표의 어느 열 값을 넣을지 정합니다. 이름이 같은 열은 저절로 이어집니다.
      </p>
      {vars.length === 0 && (
        <p className="text-xs text-muted-foreground">
          라벨에 변수가 없습니다. 글자, QR, 바코드의 내용 칸에서 「변수 넣기」를 누르면 여기에 나옵니다.
        </p>
      )}
      {vars.map((name, i) => {
        const column = linked[name];
        const value = column === null ? undefined : sample?.[columns.indexOf(column)];
        return (
          <div key={name} className="grid gap-1 rounded-md border border-border p-2">
            <Label htmlFor={`link-${i}`} className="flex min-w-0 items-center justify-between gap-2 text-xs">
              <VarChip name={name} />
              <span className="shrink-0 font-normal text-muted-foreground">{varUsage(doc, name)}</span>
            </Label>
            <SimpleSelect
              id={`link-${i}`}
              value={column === null ? null : String(columns.indexOf(column))}
              options={options}
              placeholder="값을 가져올 열 고르기"
              invalid={column === null}
              onChange={(v) => link(name, columns[Number(v)])}
            />
            {value !== undefined && (
              <p className="truncate text-xs text-muted-foreground" title={value}>
                {value.trim() === "" ? "지금 행의 값이 비어 있습니다" : `지금 들어가는 값: ${value}`}
              </p>
            )}
            {column === null && (
              <div className="grid gap-1 text-xs">
                <p className="text-destructive">
                  값을 가져올 열을 골라 주세요. 안 고르면 {`{{${name}}}`} 그대로 인쇄됩니다.
                </p>
                <div className="flex flex-wrap gap-1">
                  {freeColumns.map((c) => (
                    <Button
                      key={c}
                      variant="outline"
                      size="xs"
                      className="max-w-full"
                      title={c}
                      onClick={() => link(name, c)}
                    >
                      <span className="truncate">「{c}」 열 쓰기</span>
                    </Button>
                  ))}
                  {editable && freeColumns.length === 0 && (
                    <Button
                      variant="outline"
                      size="xs"
                      onClick={() => editTable((t) => addColumn(t, name))}
                    >
                      <PlusIcon />「{name}」 열 새로 만들기
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        );
      })}

      <div className="mt-2 grid gap-1 border-t border-border pt-3">
        <h3 className="font-medium">줄마다 다른 장수</h3>
        <p className="text-xs text-muted-foreground">
          줄마다 뽑을 장수가 다를 때만 씁니다. 장수가 적힌 열을 고르면 그 숫자만큼 인쇄하고, 숫자는
          라벨에 찍히지 않습니다. 모두 같은 장수면 인쇄 창에서 정합니다.
        </p>
        <Label htmlFor="link-copies" className="sr-only">
          장수 열
        </Label>
        <SimpleSelect
          id="link-copies"
          value={
            copiesColumn === undefined
              ? NONE
              : copiesMissing
                ? null
                : String(columns.indexOf(copiesColumn))
          }
          options={[{ value: NONE, label: "쓰지 않음" }, ...options]}
          placeholder="다시 고르기"
          invalid={copiesMissing}
          onChange={(v) =>
            setMerge(
              v === NONE ? { columnOf } : { columnOf, copiesColumn: columns[Number(v)] },
            )
          }
        />
        {suggested !== null && (
          <Button
            variant="outline"
            size="xs"
            className="max-w-full justify-self-start"
            title={suggested}
            onClick={() => setMerge({ columnOf, copiesColumn: suggested })}
          >
            <span className="truncate">「{suggested}」 열을 장수로 쓰기</span>
          </Button>
        )}
        {copiesMissing ? (
          <p className="text-xs text-destructive">
            저장된 장수 열 「{copiesColumn}」이 이 표에 없습니다.
          </p>
        ) : (
          copiesColumn !== undefined && (
            <p className="text-xs text-muted-foreground">빈 칸은 1장, 0은 그 줄을 건너뜁니다.</p>
          )
        )}
        {editable && copiesColumn === undefined && suggested === null && !columns.includes(COPIES) && (
          <Button variant="outline" size="xs" className="justify-self-start" onClick={addCopiesColumn}>
            <PlusIcon />
            장수 열 추가
          </Button>
        )}
      </div>
    </section>
  );
}

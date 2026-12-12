import * as React from "react";
import { PlusIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { resolveColumns, type DataTable } from "@/model/data";
import { collectVars } from "@/model/vars";
import { useDocStore } from "@/store/doc-store";
import { SimpleSelect } from "./simple-select";
import { editTable } from "./source-store";
import { addColumn, isEditable } from "./table";

const COPIES = "장수";
const NONE = "none";

/** 변수마다 어느 열의 값을 쓸지, 장수를 어느 열에서 읽을지 */
export function ColumnLinks({ table }: { table: DataTable }) {
  const doc = useDocStore((s) => s.doc);
  const setMerge = useDocStore((s) => s.setMerge);
  const vars = React.useMemo(() => collectVars(doc), [doc]);
  const { merge } = doc;
  const { columns } = table;
  const linked = resolveColumns(vars, columns, merge);
  const editable = isEditable(table);

  // 열 이름은 무엇이든 될 수 있어 번호로 고른다
  const options = columns.map((name, i) => ({ value: String(i), label: name }));
  const columnOf = merge?.columnOf ?? {};
  const copiesColumn = merge?.copiesColumn;
  const copiesMissing = copiesColumn !== undefined && !columns.includes(copiesColumn);

  const addCopiesColumn = () => {
    editTable((t) => addColumn(t, COPIES));
    setMerge({ columnOf, copiesColumn: COPIES });
  };

  return (
    <section className="flex flex-col gap-2">
      <h3 className="font-medium">열 연결</h3>
      {vars.length === 0 && (
        <p className="text-xs text-muted-foreground">
          양식에 변수가 없습니다. 글자나 QR 내용에 {"{{열이름}}"}을 넣으면 여기서 연결됩니다.
        </p>
      )}
      {vars.map((name, i) => {
        const column = linked[name];
        return (
          <div key={name} className="grid gap-1">
            <Label htmlFor={`link-${i}`} className="min-w-0 text-xs">
              <span className="truncate" title={name}>
                {name}
              </span>
            </Label>
            <SimpleSelect
              id={`link-${i}`}
              value={column === null ? null : String(columns.indexOf(column))}
              options={options}
              placeholder="연결할 열 고르기"
              invalid={column === null}
              onChange={(v) =>
                setMerge({ ...merge, columnOf: { ...columnOf, [name]: columns[Number(v)] } })
              }
            />
            {column === null && (
              <p className="flex items-center justify-between gap-2 text-xs text-destructive">
                연결되지 않았습니다
                {editable && (
                  <Button
                    variant="outline"
                    size="xs"
                    onClick={() => editTable((t) => addColumn(t, name))}
                  >
                    <PlusIcon />열 추가
                  </Button>
                )}
              </p>
            )}
          </div>
        );
      })}

      <div className="grid gap-1 border-t border-border pt-2">
        <Label htmlFor="link-copies" className="text-xs">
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
          options={[{ value: NONE, label: "없음" }, ...options]}
          placeholder="다시 고르기"
          invalid={copiesMissing}
          onChange={(v) =>
            setMerge(
              v === NONE ? { columnOf } : { columnOf, copiesColumn: columns[Number(v)] },
            )
          }
        />
        {copiesMissing ? (
          <p className="text-xs text-destructive">
            저장된 장수 열 「{copiesColumn}」이 이 표에 없습니다.
          </p>
        ) : (
          <p className="text-xs text-muted-foreground">빈 칸은 1장, 0은 건너뜁니다.</p>
        )}
        {editable && copiesColumn === undefined && !columns.includes(COPIES) && (
          <Button variant="outline" size="xs" className="justify-self-start" onClick={addCopiesColumn}>
            <PlusIcon />
            장수 열 추가
          </Button>
        )}
      </div>
    </section>
  );
}

// 변수를 쓸 수 있는 내용 칸 (글자, QR, 바코드)
import * as React from "react";
import { Braces, ChevronDown, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import type { LabelElement } from "@/model/types";
import { resolveColumns } from "@/model/data";
import { collectVars } from "@/model/vars";
import { useDataStore } from "@/store/data-store";
import { useDocStore } from "@/store/doc-store";
import { LiveTextArea } from "./fields";
import { insertAt, variableForColumn } from "./insert-var";

interface TemplateFieldProps {
  label?: string;
  elementId: string;
  value: string;
  toPatch: (value: string) => Partial<LabelElement>;
}

export function TemplateField({ label = "내용", elementId, value, toPatch }: TemplateFieldProps) {
  const columns = useDataStore((s) => s.table?.columns);
  const doc = useDocStore((s) => s.doc);
  const vars = React.useMemo(() => collectVars(doc), [doc]);
  const textarea = React.useRef<HTMLTextAreaElement>(null);
  const selection = React.useRef<{ start: number; end: number } | null>(null);
  const caret = React.useRef<number | null>(null);
  /** 새 변수를 넣은 뒤 이름을 바로 고쳐 칠 수 있게 고를 범위 */
  const rename = React.useRef<{ start: number; end: number } | null>(null);

  // 값이 다시 그려지면 커서가 끝으로 밀리므로 넣은 글자 바로 뒤에 다시 둔다
  React.useLayoutEffect(() => {
    if (caret.current === null) return;
    const range = rename.current ?? { start: caret.current, end: caret.current };
    rename.current = null;
    textarea.current?.setSelectionRange(range.start, range.end);
  }, [value]);

  const insert = (item: string, isColumn = columns !== undefined) => {
    const { doc: current, commit } = useDocStore.getState();
    const target =
      isColumn && columns
        ? variableForColumn(item, columns, collectVars(current), current.merge)
        : { name: item };
    const next = insertAt(value, selection.current, `{{${target.name}}}`);
    caret.current = next.caret;
    selection.current = { start: next.caret, end: next.caret };
    // 글자와 열 연결을 한 번에 넣어 실행 취소도 한 번이면 되게 한다
    commit({
      ...current,
      ...(target.merge ? { merge: target.merge } : {}),
      elements: current.elements.map((el) =>
        el.id === elementId ? ({ ...el, ...toPatch(next.text) } as LabelElement) : el,
      ),
    });
  };

  /** 아직 없는 이름으로 변수를 넣고, 이름 부분을 골라 둔다 */
  const insertNew = () => {
    let name = "변수1";
    for (let n = 2; vars.includes(name) || columns?.includes(name); n++) name = `변수${n}`;
    insert(name, false);
    if (caret.current !== null) {
      rename.current = { start: caret.current - 2 - name.length, end: caret.current - 2 };
    }
  };

  // 변수가 먼저다. 아직 어느 변수에도 안 이어진 열은 그 아래에 둔다
  const merge = doc.merge;
  const freeColumns = React.useMemo(() => {
    if (!columns) return [];
    const used = new Set(Object.values(resolveColumns(vars, columns, merge)));
    return columns.filter((c) => !used.has(c));
  }, [columns, vars, merge]);

  return (
    <div className="col-span-2 flex min-w-0 flex-col gap-1">
      <div className="flex items-center justify-between gap-1">
        <Label className="text-xs font-normal text-muted-foreground">{label}</Label>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" size="xs" />}>
            <Braces />
            변수 넣기
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-h-72 w-auto max-w-64"
            // 넣은 뒤 바로 이어 칠 수 있게 내용 칸으로 돌아간다. 그냥 닫으면 기본 동작
            finalFocus={() => (caret.current === null ? true : textarea.current)}
          >
            {vars.map((name) => (
              <DropdownMenuItem key={`v:${name}`} onClick={() => insert(name, false)}>
                <span className="truncate">{name}</span>
              </DropdownMenuItem>
            ))}
            {freeColumns.map((column) => (
              <DropdownMenuItem key={`c:${column}`} onClick={() => insert(column, true)}>
                <span className="truncate">{column}</span>
                <span className="ml-auto pl-2 text-xs text-muted-foreground">표의 열</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onClick={insertNew}>
              <Plus />새 변수
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <LiveTextArea
        label={label}
        ref={textarea}
        elementId={elementId}
        value={value}
        toPatch={toPatch}
        onFocus={() => {
          caret.current = null;
        }}
        onSelectionChange={(start, end) => {
          selection.current = { start, end };
        }}
      />
      <p className="text-xs text-muted-foreground">
        {"변수는 장마다 바뀌는 자리입니다. 인쇄할 때 「데이터」 표의 값이 들어갑니다. {{변수 이름}}처럼 직접 써도 됩니다."}
      </p>
    </div>
  );
}

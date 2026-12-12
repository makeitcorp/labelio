// 변수를 쓸 수 있는 내용 칸 (글자, QR, 바코드)
import * as React from "react";
import { Braces, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import type { LabelElement } from "@/model/types";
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

  // 값이 다시 그려지면 커서가 끝으로 밀리므로 넣은 글자 바로 뒤에 다시 둔다
  React.useLayoutEffect(() => {
    if (caret.current === null) return;
    textarea.current?.setSelectionRange(caret.current, caret.current);
  }, [value]);

  const insert = (item: string) => {
    const { doc: current, commit } = useDocStore.getState();
    const target = columns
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

  const items = columns ?? vars;

  return (
    <div className="col-span-2 flex min-w-0 flex-col gap-1">
      <div className="flex items-center justify-between gap-1">
        <Label className="text-xs font-normal text-muted-foreground">{label}</Label>
        <DropdownMenu>
          <DropdownMenuTrigger
            disabled={items.length === 0}
            title={
              items.length === 0 ? "데이터 표를 열거나 {{이름}}을 직접 쓰면 목록이 생깁니다" : undefined
            }
            render={<Button variant="ghost" size="xs" />}
          >
            <Braces />
            {columns ? "열 넣기" : "변수 넣기"}
            <ChevronDown />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-h-72 w-auto max-w-64"
            // 넣은 뒤 바로 이어 칠 수 있게 내용 칸으로 돌아간다. 그냥 닫으면 기본 동작
            finalFocus={() => (caret.current === null ? true : textarea.current)}
          >
            {items.map((item) => (
              <DropdownMenuItem key={item} onClick={() => insert(item)}>
                <span className="truncate">{item}</span>
              </DropdownMenuItem>
            ))}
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
        {"{{이름}}처럼 쓰면 인쇄할 때 값을 바꿔 넣을 수 있습니다."}
      </p>
    </div>
  );
}

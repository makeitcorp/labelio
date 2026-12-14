import * as React from "react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/error-message";
import { cn } from "@/lib/utils";
import { parseIntIn } from "./int";
import { parsePaste, type PasteResult } from "./paste";
import { SimpleSelect } from "./simple-select";
import { MAX_TABLE_ROWS, numberRange } from "./table";

interface PasteProps {
  vars: string[];
  onApply: (result: PasteResult) => void;
  onCancel: () => void;
}

export function PastePanel({ vars, onApply, onCancel }: PasteProps) {
  const [text, setText] = React.useState("");
  // 사용자가 정하기 전에는 첫 줄을 보고 스스로 정한다
  const [header, setHeader] = React.useState<boolean | undefined>(undefined);
  const result = React.useMemo(() => parsePaste(text, vars, header), [text, vars, header]);
  const { columns, rows, mismatched, hasHeader } = result;
  const tooMany = rows.length > MAX_TABLE_ROWS;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2 overflow-y-auto p-1">
      <p className="text-xs text-muted-foreground">
        엑셀에서 복사한 칸이나 쉼표로 나눈 글을 붙여넣으세요. 한 줄이 라벨 한 장입니다.
        {vars.length > 0 &&
          !hasHeader &&
          ` 머리글이 없으면 앞에서부터 ${vars.join(", ")} 순서로 넣습니다.`}
      </p>
      <Textarea
        autoFocus
        aria-label="붙여넣을 값"
        className="field-sizing-fixed min-h-32 flex-1 resize-none font-mono text-xs md:text-xs"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Label className="text-xs font-normal">
        <Checkbox checked={hasHeader} disabled={!text.trim()} onCheckedChange={setHeader} />첫 줄은
        머리글
      </Label>
      {rows.length > 0 && (
        <p className="truncate text-xs text-muted-foreground">열: {columns.join(", ")}</p>
      )}
      {mismatched.length > 0 && (
        <p className="text-xs text-destructive">
          칸 수가 다른 줄: {mismatched.slice(0, 10).join(", ")}
          {mismatched.length > 10 && ` 외 ${mismatched.length - 10}줄`}
        </p>
      )}
      {tooMany && (
        <p className="text-xs text-destructive">
          한 번에 {MAX_TABLE_ROWS.toLocaleString()}행까지 넣을 수 있습니다.
        </p>
      )}
      <div className="flex shrink-0 gap-2">
        <Button size="sm" disabled={rows.length === 0 || tooMany} onClick={() => onApply(result)}>
          {rows.length}행으로 표 만들기
        </Button>
        <Button variant="outline" size="sm" onClick={onCancel}>
          취소
        </Button>
      </div>
    </div>
  );
}

interface RangeProps {
  columns: string[];
  /** 처음에 골라 둘 열 */
  initial?: string;
  onApply: (column: string, values: string[]) => void;
  onCancel: () => void;
}

export function RangePanel({ columns, initial, onApply, onCancel }: RangeProps) {
  const [column, setColumn] = React.useState(() =>
    Math.max(0, initial === undefined ? 0 : columns.indexOf(initial)),
  );
  const [prefix, setPrefix] = React.useState("");
  const [start, setStart] = React.useState("1");
  const [end, setEnd] = React.useState("10");
  const [digits, setDigits] = React.useState("3");

  const toInt = (text: string) => parseIntIn(text, 0, Number.MAX_SAFE_INTEGER) ?? NaN;
  let values: string[] = [];
  let error: string | null = null;
  try {
    values = numberRange({ prefix, start: toInt(start), end: toInt(end), digits: toInt(digits) });
  } catch (e) {
    error = errorMessage(e, "번호 범위가 잘못되었습니다");
  }

  const field = (id: string, label: string, value: string, set: (v: string) => void) => (
    <div className="grid gap-1.5">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Input id={id} className="h-7" value={value} onChange={(e) => set(e.target.value)} />
    </div>
  );

  return (
    <div className="flex max-w-md flex-col gap-3 p-1">
      <p className="text-xs text-muted-foreground">
        한 열을 001, 002처럼 이어지는 번호로 채웁니다. 번호 하나가 라벨 한 장입니다.
      </p>
      <div className="grid gap-1.5">
        <Label htmlFor="range-column" className="text-xs">
          채울 열
        </Label>
        <SimpleSelect
          id="range-column"
          value={String(column)}
          options={columns.map((name, i) => ({ value: String(i), label: name }))}
          onChange={(v) => setColumn(Number(v))}
        />
      </div>
      <div className="grid grid-cols-4 gap-2">
        {field("range-prefix", "앞에 붙일 글자", prefix, setPrefix)}
        {field("range-start", "시작", start, setStart)}
        {field("range-end", "끝", end, setEnd)}
        {field("range-digits", "자릿수", digits, setDigits)}
      </div>
      <p className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
        {error ??
          (values.length === 1 ? values[0] : `${values[0]} ~ ${values[values.length - 1]}`)}
      </p>
      <div className="flex gap-2">
        <Button
          size="sm"
          disabled={error !== null}
          onClick={() => onApply(columns[column], values)}
        >
          {error ? "채우기" : `${values.length}행으로 채우기`}
        </Button>
        <Button variant="outline" size="sm" onClick={onCancel}>
          취소
        </Button>
      </div>
    </div>
  );
}

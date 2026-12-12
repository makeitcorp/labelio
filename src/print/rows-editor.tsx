import * as React from "react";
import { PlusIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/error-message";
import { cn } from "@/lib/utils";
import type { VarRow } from "@/model/types";
import { fillColumn, MAX_ROWS, numberRange, parseIntIn, parsePaste } from "./rows";

interface Props {
  vars: string[];
  rows: VarRow[];
  onChange: (rows: VarRow[]) => void;
  /** 미리보기에 보여 줄 줄 */
  activeIndex: number;
  onActivate: (index: number) => void;
  disabled: boolean;
}

/** 변수 값 목록. 한 줄이 라벨 한 장 */
export function RowsEditor({ vars, rows, onChange, activeIndex, onActivate, disabled }: Props) {
  const [tab, setTab] = React.useState("table");

  const replace = (next: VarRow[]) => {
    onChange(next);
    onActivate(0);
    setTab("table");
  };

  return (
    <Tabs value={tab} onValueChange={(v) => setTab(String(v))}>
      <TabsList>
        <TabsTrigger value="table">값 목록 ({rows.length})</TabsTrigger>
        <TabsTrigger value="paste" disabled={disabled}>
          붙여넣기
        </TabsTrigger>
        <TabsTrigger value="range" disabled={disabled}>
          번호 범위
        </TabsTrigger>
      </TabsList>

      <TabsContent value="table" className="flex flex-col gap-2">
        <div className="max-h-56 overflow-auto rounded-md border border-border">
          <table className="w-full border-collapse text-xs">
            <thead className="sticky top-0 z-10 bg-muted">
              <tr>
                <th className="w-10 px-2 py-1.5 text-right font-medium">번호</th>
                {vars.map((name) => (
                  <th key={name} className="min-w-28 px-2 py-1.5 text-left font-medium">
                    {name}
                  </th>
                ))}
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {rows.map((row, i) => (
                <tr
                  key={i}
                  className={cn("border-t border-border", i === activeIndex && "bg-accent")}
                  onFocus={() => onActivate(i)}
                  onClick={() => onActivate(i)}
                >
                  <td className="px-2 text-right text-muted-foreground">{i + 1}</td>
                  {vars.map((name) => (
                    <td key={name} className="p-1">
                      {/* 한 줄 입력칸은 값 안의 줄바꿈을 지워 버린다 */}
                      <Textarea
                        rows={(row[name] ?? "").split("\n").length}
                        className="min-h-7 resize-none bg-background px-2 py-1"
                        aria-label={`${i + 1}번째 ${name}`}
                        value={row[name] ?? ""}
                        disabled={disabled}
                        onChange={(e) =>
                          onChange(
                            rows.map((r, j) => (j === i ? { ...r, [name]: e.target.value } : r)),
                          )
                        }
                      />
                    </td>
                  ))}
                  <td className="p-1">
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      aria-label={`${i + 1}번째 줄 삭제`}
                      disabled={disabled || rows.length === 1}
                      onClick={(e) => {
                        e.stopPropagation();
                        onChange(rows.filter((_, j) => j !== i));
                        onActivate(Math.min(activeIndex, rows.length - 2));
                      }}
                    >
                      <XIcon />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="self-start"
          disabled={disabled || rows.length >= MAX_ROWS}
          onClick={() => {
            onChange([...rows, Object.fromEntries(vars.map((name) => [name, ""]))]);
            onActivate(rows.length);
          }}
        >
          <PlusIcon />줄 추가
        </Button>
      </TabsContent>

      <TabsContent value="paste">
        <PastePanel vars={vars} onApply={replace} />
      </TabsContent>
      <TabsContent value="range">
        <RangePanel vars={vars} onApply={(name, values) => replace(fillColumn(rows, name, values))} />
      </TabsContent>
    </Tabs>
  );
}

function PastePanel({ vars, onApply }: { vars: string[]; onApply: (rows: VarRow[]) => void }) {
  const [text, setText] = React.useState("");
  const { rows, mismatched, hasHeader } = React.useMemo(() => parsePaste(text, vars), [text, vars]);
  const tooMany = rows.length > MAX_ROWS;

  return (
    <div className="flex flex-col gap-2">
      <p className="text-xs text-muted-foreground">
        줄마다 라벨 한 장입니다.
        {vars.length > 1 && ` 칸은 탭이나 쉼표로 나누고 순서는 ${vars.join(", ")}입니다.`}
      </p>
      <Textarea
        aria-label="붙여넣을 값"
        className="field-sizing-fixed h-36 font-mono text-xs"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      {hasHeader && (
        <p className="text-xs text-muted-foreground">
          첫 줄은 머리글로 보고 뺐습니다. 값은 머리글의 열 순서대로 넣습니다.
        </p>
      )}
      {mismatched.length > 0 && (
        <p className="text-xs text-destructive">
          칸 수가 변수 수({vars.length}개)와 다른 줄: {mismatched.slice(0, 10).join(", ")}
          {mismatched.length > 10 && ` 외 ${mismatched.length - 10}줄`}
        </p>
      )}
      {tooMany && (
        <p className="text-xs text-destructive">한 번에 {MAX_ROWS}줄까지 넣을 수 있습니다.</p>
      )}
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={rows.length === 0 || tooMany}
        onClick={() => onApply(rows)}
      >
        {rows.length}줄로 목록 바꾸기
      </Button>
    </div>
  );
}

function RangePanel({
  vars,
  onApply,
}: {
  vars: string[];
  onApply: (name: string, values: string[]) => void;
}) {
  const [name, setName] = React.useState(vars[0]);
  const [prefix, setPrefix] = React.useState("");
  const [start, setStart] = React.useState("1");
  const [end, setEnd] = React.useState("10");
  const [digits, setDigits] = React.useState("3");

  const toInt = (text: string) => parseIntIn(text, 0, Number.MAX_SAFE_INTEGER) ?? NaN;
  let values: string[] = [];
  let error: string | null = null;
  try {
    values = numberRange({
      prefix,
      start: toInt(start),
      end: toInt(end),
      digits: toInt(digits),
    });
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
    <div className="flex flex-col gap-2">
      {vars.length > 1 && (
        <div className="grid gap-1.5">
          <Label htmlFor="range-var" className="text-xs">
            채울 변수
          </Label>
          <Select value={name} onValueChange={(v) => v !== null && setName(v)}>
            <SelectTrigger id="range-var" size="sm" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {vars.map((v) => (
                <SelectItem key={v} value={v}>
                  {v}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="grid grid-cols-4 gap-2">
        {field("range-prefix", "접두", prefix, setPrefix)}
        {field("range-start", "시작", start, setStart)}
        {field("range-end", "끝", end, setEnd)}
        {field("range-digits", "자릿수", digits, setDigits)}
      </div>
      <p className={cn("text-xs", error ? "text-destructive" : "text-muted-foreground")}>
        {error ??
          (values.length === 1 ? values[0] : `${values[0]} ~ ${values[values.length - 1]}`)}
      </p>
      <Button
        variant="secondary"
        size="sm"
        className="self-start"
        disabled={error !== null}
        onClick={() => onApply(name, values)}
      >
        {values.length}줄 채우기
      </Button>
    </div>
  );
}

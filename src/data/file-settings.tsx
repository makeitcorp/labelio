import * as React from "react";
import { Loader2Icon, TriangleAlertIcon } from "lucide-react";
import { toast } from "sonner";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import type { TableDelimiter, TableEncoding, TableReadOptions } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { parseIntIn } from "./int";
import { SimpleSelect, type Option } from "./simple-select";
import { loadFile, useSourceStore } from "./source-store";

const AUTO = "auto";
const ENCODINGS: Record<TableEncoding, string> = {
  "utf-8": "UTF-8",
  "euc-kr": "한국어 (CP949)",
  "utf-16le": "UTF-16 LE",
  "utf-16be": "UTF-16 BE",
};
const DELIMITERS: Record<TableDelimiter, string> = {
  ",": "쉼표",
  "\t": "탭",
  ";": "세미콜론",
  "|": "세로줄 |",
};

/** 「자동」에는 실제로 읽은 설정을 같이 보여 준다 */
function withAuto(names: Record<string, string>, detected: string | null): Option[] {
  return [
    { value: AUTO, label: detected ? `자동 (${names[detected] ?? detected})` : "자동" },
    ...Object.entries(names).map(([value, label]) => ({ value, label })),
  ];
}

/** 파일 읽기 설정. 바꾸면 바로 다시 읽는다 */
export function FileSettings() {
  const file = useSourceStore((s) => s.file);
  const options = useSourceStore((s) => s.options);
  const [loading, setLoading] = React.useState(false);
  const [skipDraft, setSkipDraft] = React.useState<string | null>(null);
  if (!file) return null;

  const reread = async (patch: TableReadOptions) => {
    setLoading(true);
    try {
      await loadFile(file.path, { ...options, ...patch });
    } catch (e) {
      toast.error(errorMessage(e, "파일을 다시 읽지 못했습니다"));
    } finally {
      setLoading(false);
    }
  };

  const commitSkip = () => {
    if (skipDraft === null) return;
    const n = parseIntIn(skipDraft, 0, 1000);
    setSkipDraft(null);
    if (n === null) toast.error("건너뛸 줄 수는 0~1000으로 넣어 주세요");
    else if (n !== file.skipRows) void reread({ skipRows: n });
  };

  return (
    <section className="flex flex-col gap-2">
      <h3 className="flex items-center gap-2 font-medium">
        읽기 설정
        {loading && <Loader2Icon className="size-3.5 animate-spin text-muted-foreground" />}
      </h3>
      {file.sheets.length > 0 && (
        <div className="grid gap-1">
          <Label htmlFor="data-sheet" className="text-xs">
            시트
          </Label>
          <SimpleSelect
            id="data-sheet"
            value={file.sheet}
            disabled={loading}
            options={file.sheets.map((s) => ({ value: s, label: s }))}
            onChange={(sheet) => void reread({ sheet })}
          />
        </div>
      )}
      {file.kind === "csv" && (
        <>
          <div className="grid gap-1">
            <Label htmlFor="data-encoding" className="text-xs">
              인코딩
            </Label>
            <SimpleSelect
              id="data-encoding"
              value={options.encoding ?? AUTO}
              disabled={loading}
              options={withAuto(ENCODINGS, options.encoding ? null : file.encoding)}
              onChange={(v) =>
                void reread({ encoding: v === AUTO ? undefined : (v as TableEncoding) })
              }
            />
            <p className="text-xs text-muted-foreground">
              한글이 깨져 보이면 인코딩을 바꿔 보세요.
            </p>
          </div>
          <div className="grid gap-1">
            <Label htmlFor="data-delimiter" className="text-xs">
              구분자
            </Label>
            <SimpleSelect
              id="data-delimiter"
              value={options.delimiter ?? AUTO}
              disabled={loading}
              options={withAuto(DELIMITERS, options.delimiter ? null : file.delimiter)}
              onChange={(v) =>
                void reread({ delimiter: v === AUTO ? undefined : (v as TableDelimiter) })
              }
            />
          </div>
        </>
      )}
      <Label className="text-xs font-normal">
        <Checkbox
          checked={file.headerRow}
          disabled={loading}
          onCheckedChange={(headerRow) => void reread({ headerRow })}
        />
        첫 줄은 머리글
      </Label>
      <div className="flex items-center justify-between gap-2">
        <Label htmlFor="data-skip" className="text-xs">
          앞에서 건너뛸 줄
        </Label>
        <Input
          id="data-skip"
          inputMode="numeric"
          className="h-7 w-16"
          disabled={loading}
          value={skipDraft ?? String(file.skipRows)}
          onChange={(e) => setSkipDraft(e.target.value)}
          onBlur={commitSkip}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.nativeEvent.isComposing) commitSkip();
          }}
        />
      </div>
      {(file.truncated || file.warnings.length > 0) && (
        <ul className="flex flex-col gap-1 rounded-md bg-destructive/10 p-2 text-xs text-destructive">
          {file.truncated && (
            <Notice>
              전체 {file.totalRows.toLocaleString()}행 가운데 앞부분만 읽었습니다. 나머지는 파일을
              나눠서 여세요.
            </Notice>
          )}
          {file.warnings.map((w) => (
            <Notice key={w}>{w}</Notice>
          ))}
        </ul>
      )}
    </section>
  );
}

function Notice({ children }: { children: React.ReactNode }) {
  return (
    <li className="flex gap-1.5">
      <TriangleAlertIcon className="mt-0.5 size-3.5 shrink-0" />
      <span>{children}</span>
    </li>
  );
}

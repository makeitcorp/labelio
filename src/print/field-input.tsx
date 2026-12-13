import * as React from "react";
import { toast } from "sonner";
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
import type { FieldDef } from "@/ipc/commands";
import { errorMessage } from "@/lib/error-message";
import { platform } from "@/platform";

/** 목록에서 "정하지 않음"을 나타내는 값 */
const NONE = "__none__";

export function Choice({
  id,
  label,
  value,
  items,
  emptyLabel,
  onChange,
}: {
  id: string;
  label: string;
  /** 빈 글자면 정하지 않음 */
  value: string;
  items: { value: string; label: string }[];
  /** 있으면 비울 수 있는 칸 */
  emptyLabel?: string;
  onChange: (value: string) => void;
}) {
  const all = emptyLabel ? [{ value: NONE, label: emptyLabel }, ...items] : items;
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Select
        value={value || (emptyLabel ? NONE : null)}
        onValueChange={(v) => v !== null && onChange(v === NONE ? "" : v)}
        items={all}
      >
        <SelectTrigger id={id} className="w-full">
          <SelectValue placeholder="골라 주세요" />
        </SelectTrigger>
        <SelectContent>
          {all.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** 등록부가 준 칸 정의 하나를 그린다 */
export function FieldInput({
  idPrefix,
  field,
  value,
  onChange,
}: {
  idPrefix: string;
  field: FieldDef;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = `${idPrefix}-${field.key}`;
  const label = field.required ? field.label : `${field.label} (선택)`;
  const [picking, setPicking] = React.useState(false);

  if (field.kind === "select") {
    return (
      <Choice
        id={id}
        label={label}
        value={value}
        items={field.choices}
        emptyLabel={field.required ? undefined : "정하지 않음"}
        onChange={onChange}
      />
    );
  }

  const browse = async () => {
    setPicking(true);
    try {
      const path = await platform.pickOutputFile();
      if (path) onChange(path);
    } catch (e) {
      toast.error(errorMessage(e, "파일을 고르지 못했습니다"));
    } finally {
      setPicking(false);
    }
  };

  const isFile = field.kind === "file";
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          className="min-w-0 flex-1"
          value={value}
          title={isFile ? value : undefined}
          placeholder={field.placeholder ?? undefined}
          // 화면 키보드의 숫자판에는 빼기가 없어서 음수를 받는 칸은 글자판으로 연다
          inputMode={field.kind === "number" && !((field.min ?? 0) < 0) ? "numeric" : undefined}
          readOnly={isFile}
          autoCapitalize="off"
          autoCorrect="off"
          spellCheck={false}
          onChange={(e) => onChange(e.target.value)}
        />
        {isFile && (
          <Button type="button" variant="outline" disabled={picking} onClick={() => void browse()}>
            찾아보기
          </Button>
        )}
      </div>
    </div>
  );
}

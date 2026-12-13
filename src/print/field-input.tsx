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

  if (field.kind === "device") {
    return <DeviceInput id={id} label={label} value={value} onChange={onChange} />;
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

/** 주변에서 찾은 블루투스 프린터 중 하나를 고른다. 값은 기기 id */
function DeviceInput({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const [found, setFound] = React.useState<{ id: string; name: string }[] | null>(null);
  const [searching, setSearching] = React.useState(false);
  // 부모가 그릴 때마다 새 함수를 주므로 최신 것을 따로 들고 있는다. 아니면 찾기가 되풀이된다
  const current = React.useRef(value);
  const change = React.useRef(onChange);
  React.useEffect(() => {
    current.current = value;
    change.current = onChange;
  });

  const search = React.useCallback(async () => {
    if (!platform.findDevices) return;
    setSearching(true);
    try {
      const list = await platform.findDevices();
      setFound(list);
      // 하나뿐이면 고를 것이 없다
      if (!current.current && list.length === 1) change.current(list[0].id);
    } catch (e) {
      toast.error(errorMessage(e, "프린터를 찾지 못했습니다"));
    } finally {
      setSearching(false);
    }
  }, []);

  React.useEffect(() => {
    // 이미 고른 기기는 붙어 있으면 찾기에 안 나오므로 새로 고를 때만 저절로 찾는다
    if (!value) void search();
    // 처음 한 번만
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const items = (found ?? []).map((d) => ({ value: d.id, label: d.name }));
  if (value && !items.some((item) => item.value === value)) {
    items.unshift({ value, label: "지금 쓰는 프린터" });
  }
  return (
    <div className="grid gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Select value={value || null} onValueChange={(v) => v !== null && onChange(v)} items={items}>
          <SelectTrigger id={id} className="min-w-0 flex-1">
            <SelectValue
              placeholder={
                searching ? "찾는 중..." : found?.length === 0 ? "찾지 못했습니다" : "골라 주세요"
              }
            />
          </SelectTrigger>
          <SelectContent>
            {items.map((item) => (
              <SelectItem key={item.value} value={item.value}>
                {item.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Button type="button" variant="outline" disabled={searching} onClick={() => void search()}>
          {searching ? "찾는 중" : "다시 찾기"}
        </Button>
      </div>
      {found?.length === 0 && !searching && (
        <p className="text-xs text-muted-foreground">
          프린터가 켜져 있는지, 휴대폰 앱에 붙어 있지 않은지 확인해 주세요.
        </p>
      )}
    </div>
  );
}

// 속성 입력칸. 값은 확정(blur·Enter)할 때만 문서에 넣어 실행 취소 기록이 한 번만 남는다.
import * as React from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { letterOf } from "@/hooks/shortcut-keys";
import { cn } from "@/lib/utils";
import { dotsToMm, mmToDots } from "@/model/units";
import type { LabelElement } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { clamp, parseNumber } from "./number";

/** 저장·열기 단축키는 포커스를 옮기지 않으므로 그 전에 입력 중이던 값을 넣어야 한다 */
function isFileShortcut(e: React.KeyboardEvent): boolean {
  return (e.metaKey || e.ctrlKey) && ["s", "o", "n", "p"].includes(letterOf(e.nativeEvent));
}

/** 선택이 바뀌어 입력칸이 blur 없이 사라져도 마지막 값을 잃지 않게 한다 */
function useFlushOnUnmount(flush: () => void) {
  const latest = React.useRef(flush);
  React.useLayoutEffect(() => {
    latest.current = flush;
  });
  React.useEffect(() => () => latest.current(), []);
}

export function Field({
  label,
  hint,
  className,
  children,
}: {
  label: string;
  hint?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-1", className)}>
      <div className="flex items-baseline justify-between gap-1">
        <Label className="text-xs font-normal text-muted-foreground">{label}</Label>
        {hint && <span className="truncate text-[0.7rem] text-muted-foreground">{hint}</span>}
      </div>
      {children}
    </div>
  );
}

interface NumberInputProps {
  label: string;
  value: number;
  onCommit: (value: number) => void;
  unit?: string;
  min?: number;
  max?: number;
  step?: number;
  integer?: boolean;
  disabled?: boolean;
  className?: string;
}

export function NumberInput({
  label,
  value,
  onCommit,
  unit,
  min = -Infinity,
  max = Infinity,
  step = 1,
  integer = false,
  disabled,
  className,
}: NumberInputProps) {
  const [draft, setDraft] = React.useState<string | null>(null);
  // 같은 이벤트 안에서 Enter 확정과 blur가 이어져도 두 번 넣지 않도록 ref로도 들고 있는다
  const pending = React.useRef<string | null>(null);

  const edit = (next: string | null) => {
    pending.current = next;
    setDraft(next);
  };

  const normalize = (n: number) => clamp(integer ? Math.round(n) : n, min, max);

  const flush = () => {
    if (pending.current === null) return;
    const parsed = parseNumber(pending.current);
    pending.current = null;
    if (parsed === null) return;
    const next = normalize(parsed);
    if (next !== value) onCommit(next);
  };
  useFlushOnUnmount(flush);

  const commit = () => {
    flush();
    setDraft(null);
  };

  return (
    <div className="relative">
      <Input
        aria-label={label}
        inputMode="decimal"
        autoComplete="off"
        disabled={disabled}
        value={draft ?? String(value)}
        className={cn("h-7 px-2 tabular-nums", unit && "pr-9", className)}
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => edit(e.currentTarget.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" || isFileShortcut(e)) {
            commit();
          } else if (e.key === "Escape" && pending.current !== null) {
            // 팝오버 안이면 첫 Esc는 입력만 되돌리고 팝오버는 열어 둔다
            edit(null);
            e.stopPropagation();
          } else if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            const current = parseNumber(pending.current ?? "") ?? value;
            const delta = (e.key === "ArrowUp" ? 1 : -1) * step * (e.shiftKey ? 10 : 1);
            edit(String(normalize(Math.round((current + delta) * 100) / 100)));
          }
        }}
      />
      {unit && (
        <span className="pointer-events-none absolute inset-y-0 right-2 flex items-center text-xs text-muted-foreground">
          {unit}
        </span>
      )}
    </div>
  );
}

export function NumberField({ hint, className, ...props }: NumberInputProps & { hint?: React.ReactNode }) {
  return (
    <Field label={props.label} hint={hint} className={className}>
      <NumberInput {...props} />
    </Field>
  );
}

interface MmFieldProps {
  label: string;
  dots: number;
  dpi: number;
  onCommit: (dots: number) => void;
  minDots?: number;
  disabled?: boolean;
  className?: string;
}

/** mm로 보여 주고 도트로 저장한다 */
export function MmField({ label, dots, dpi, onCommit, minDots, disabled, className }: MmFieldProps) {
  return (
    <NumberField
      label={label}
      hint={`${dots}도트`}
      unit="mm"
      step={0.5}
      value={dotsToMm(dots, dpi)}
      disabled={disabled}
      className={className}
      onCommit={(mm) => {
        const next = Math.max(minDots ?? -Infinity, mmToDots(mm, dpi));
        if (next !== dots) onCommit(next);
      }}
    />
  );
}

/**
 * 글자 내용처럼 치는 동안 캔버스에 바로 보여야 하는 칸.
 * 치는 동안은 기록 없이 바꾸고 포커스가 떠날 때 한 번만 기록한다.
 */
export function LiveTextArea({
  label,
  elementId,
  value,
  toPatch,
  disabled,
  placeholder,
  ref,
  onFocus,
  onSelectionChange,
}: {
  label: string;
  elementId: string;
  value: string;
  toPatch: (value: string) => Partial<LabelElement>;
  disabled?: boolean;
  placeholder?: string;
  ref?: React.Ref<HTMLTextAreaElement>;
  onFocus?: () => void;
  /** 포커스가 떠날 때의 선택 범위 */
  onSelectionChange?: (start: number, end: number) => void;
}) {
  const before = React.useRef<{ doc: ReturnType<typeof useDocStore.getState>["doc"]; value: string } | null>(
    null,
  );

  const write = (next: string) => {
    const { doc, setTransient } = useDocStore.getState();
    before.current ??= { doc, value };
    setTransient({
      ...doc,
      elements: doc.elements.map((el) =>
        el.id === elementId ? ({ ...el, ...toPatch(next) } as LabelElement) : el,
      ),
    });
  };

  const flush = () => {
    const start = before.current;
    if (!start) return;
    before.current = null;
    const { doc, setTransient, commitTransient } = useDocStore.getState();
    // 그 사이 다른 문서를 열었으면 옛 문서를 기록에 넣지 않는다
    if (!doc.elements.some((el) => el.id === elementId)) return;
    // 고쳤다가 되돌려 놓았으면 기록할 것이 없다
    if (start.value === value) setTransient(start.doc);
    else commitTransient(start.doc);
  };
  useFlushOnUnmount(flush);

  return (
    <Textarea
      ref={ref}
      onFocus={onFocus}
      aria-label={label}
      value={value}
      disabled={disabled}
      placeholder={placeholder}
      spellCheck={false}
      className="max-h-40 min-h-14 px-2 py-1.5"
      onChange={(e) => write(e.currentTarget.value)}
      onBlur={(e) => {
        onSelectionChange?.(e.currentTarget.selectionStart, e.currentTarget.selectionEnd);
        flush();
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (isFileShortcut(e)) flush();
        else if (e.key === "Escape") e.currentTarget.blur();
      }}
    />
  );
}

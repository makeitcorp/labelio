import * as React from "react";
import { ChevronDown, ChevronUp, Eye, EyeOff, Lock, LockOpen } from "lucide-react";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { LabelElement } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { ELEMENT_INFO, elementTitle, patchElement } from "./element-info";
import { IconButton } from "./icon-button";
import { dropIndex } from "./layer-order";

const DRAG_THRESHOLD = 4;

interface Drag {
  id: string;
  /** 놓일 틈의 번호. 화면 위에서부터 0 */
  gap: number;
}

function NameInput({ el, onDone }: { el: LabelElement; onDone: () => void }) {
  const [draft, setDraft] = React.useState(el.name ?? elementTitle(el));
  const cancelled = React.useRef(false);
  return (
    <Input
      autoFocus
      aria-label="레이어 이름"
      value={draft}
      placeholder={ELEMENT_INFO[el.type].label}
      className="h-6 flex-1 px-1.5"
      onFocus={(e) => e.currentTarget.select()}
      onPointerDown={(e) => e.stopPropagation()}
      onChange={(e) => setDraft(e.currentTarget.value)}
      onBlur={() => {
        const name = draft.trim();
        // 자동으로 붙은 이름 그대로면 저장하지 않아야 내용을 고칠 때 이름도 따라간다
        if (!cancelled.current && name !== (el.name ?? elementTitle(el))) {
          patchElement(el.id, { name: name || undefined });
        }
        onDone();
      }}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === "Escape") cancelled.current = true;
        if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur();
      }}
    />
  );
}

export function Layers() {
  const elements = useDocStore((s) => s.doc.elements);
  const selectedIds = useDocStore((s) => s.selectedIds);
  const select = useDocStore((s) => s.select);
  const reorder = useDocStore((s) => s.reorder);
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [drag, setDrag] = React.useState<Drag | null>(null);
  const listRef = React.useRef<HTMLUListElement>(null);
  const press = React.useRef<{ id: string; y: number } | null>(null);

  // 배열 뒤쪽이 위에 그려지므로 목록은 뒤집어서 보여 준다
  const layers = [...elements].reverse();

  const gapAt = (clientY: number) => {
    const rows = [...(listRef.current?.children ?? [])];
    const i = rows.findIndex((row) => {
      const r = row.getBoundingClientRect();
      return clientY < r.top + r.height / 2;
    });
    return i < 0 ? rows.length : i;
  };

  const drop = () => {
    press.current = null;
    if (!drag) return;
    setDrag(null);
    const from = elements.findIndex((el) => el.id === drag.id);
    const to = dropIndex(elements.length, from, drag.gap);
    if (from >= 0 && to !== from) reorder(drag.id, to);
  };

  if (layers.length === 0) {
    return (
      <p className="text-xs text-muted-foreground">
        아직 요소가 없습니다. 도구에서 글자나 QR을 추가하세요.
      </p>
    );
  }

  return (
    <ul ref={listRef} className="flex flex-col">
      {layers.map((el, row) => {
        const Icon = ELEMENT_INFO[el.type].icon;
        const selected = selectedIds.includes(el.id);
        const index = elements.length - 1 - row;
        return (
          <li
            key={el.id}
            className={cn(
              // 테두리 자리를 늘 잡아 둬야 끄는 동안 목록이 흔들리지 않는다
              "group/layer flex h-8 touch-none items-center pointer-coarse:h-12 pointer-coarse:touch-pan-y gap-1.5 border-y-2 border-transparent rounded-sm px-1.5",
              selected ? "bg-accent text-accent-foreground" : "hover:bg-muted/50",
              drag?.id === el.id && "opacity-50",
              drag?.gap === row && "border-t-primary",
              drag?.gap === layers.length && row === layers.length - 1 && "border-b-primary",
            )}
            onPointerDown={(e) => {
              if (e.button !== 0 || (e.target as HTMLElement).closest("button[aria-label]")) return;
              press.current = { id: el.id, y: e.clientY };
              e.currentTarget.setPointerCapture(e.pointerId);
            }}
            onPointerMove={(e) => {
              const p = press.current;
              // 손가락으로 끄는 것은 목록 넘기기다. 순서는 앞으로·뒤로 버튼으로 바꾼다
              if (e.pointerType === "touch") return;
              if (!p || (!drag && Math.abs(e.clientY - p.y) < DRAG_THRESHOLD)) return;
              setDrag({ id: p.id, gap: gapAt(e.clientY) });
            }}
            onPointerUp={(e) => {
              if (press.current && !drag) {
                if (e.shiftKey || e.metaKey || e.ctrlKey) {
                  select(
                    selected ? selectedIds.filter((id) => id !== el.id) : [...selectedIds, el.id],
                  );
                } else {
                  select([el.id]);
                }
              }
              drop();
            }}
            onPointerCancel={() => {
              press.current = null;
              setDrag(null);
            }}
            onDoubleClick={(e) => {
              if (!(e.target as HTMLElement).closest("button[aria-label]")) setEditingId(el.id);
            }}
          >
            <Icon className="size-3.5 shrink-0 text-muted-foreground" />
            {editingId === el.id ? (
              <NameInput el={el} onDone={() => setEditingId(null)} />
            ) : (
              <button
                type="button"
                aria-pressed={selected}
                title="두 번 눌러 이름 바꾸기"
                className={cn(
                  "min-w-0 flex-1 truncate text-left text-sm outline-none focus-visible:underline",
                  el.hidden && "text-muted-foreground line-through",
                )}
                // 마우스 선택은 li의 pointerup이 맡고, 여기는 키보드(detail 0)만 받는다
                onClick={(e) => {
                  if (e.detail === 0) select([el.id]);
                }}
              >
                {elementTitle(el)}
              </button>
            )}
            <div className="flex shrink-0">
              <div
                className={cn(
                  "hidden group-focus-within/layer:flex group-hover/layer:flex",
                  selected && "pointer-coarse:flex",
                )}
              >
                <IconButton
                  size="icon-xs"
                  icon={ChevronUp}
                  label="앞으로"
                  disabled={row === 0}
                  onClick={() => reorder(el.id, index + 1)}
                />
                <IconButton
                  size="icon-xs"
                  icon={ChevronDown}
                  label="뒤로"
                  disabled={index === 0}
                  onClick={() => reorder(el.id, index - 1)}
                />
              </div>
              <IconButton
                size="icon-xs"
                icon={el.hidden ? EyeOff : Eye}
                label={el.hidden ? "보이기" : "숨기기"}
                aria-pressed={!!el.hidden}
                className={cn(!el.hidden && "text-muted-foreground/60")}
                onClick={() => patchElement(el.id, { hidden: !el.hidden })}
              />
              <IconButton
                size="icon-xs"
                icon={el.locked ? Lock : LockOpen}
                label={el.locked ? "잠금 풀기" : "잠그기"}
                aria-pressed={!!el.locked}
                className={cn(!el.locked && "text-muted-foreground/60")}
                onClick={() => patchElement(el.id, { locked: !el.locked })}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

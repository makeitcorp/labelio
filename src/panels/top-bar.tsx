import * as React from "react";
import { Redo2, Ruler, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { DataControls } from "@/data";
import { FileControls } from "@/file";
import { dotsToMm } from "@/model/units";
import { platform } from "@/platform";
import { PrintControls } from "@/print";
import { useDocStore } from "@/store/doc-store";
import { UpdateMenu } from "@/update";
import { IconButton } from "./icon-button";
import { LabelSizeForm } from "./label-size-form";

const isMac = typeof navigator !== "undefined" && /Mac/i.test(navigator.userAgent);
const UNDO_KEY = isMac ? "⌘Z" : "Ctrl+Z";
const REDO_KEY = isMac ? "⇧⌘Z" : "Ctrl+Shift+Z";

function DocName() {
  const name = useDocStore((s) => s.doc.name);
  const dirty = useDocStore((s) => s.dirty);
  const [draft, setDraft] = React.useState<string | null>(null);

  if (draft !== null) {
    const finish = () => {
      const next = draft.trim();
      if (next && next !== name) useDocStore.getState().setName(next);
      setDraft(null);
    };
    return (
      <Input
        autoFocus
        aria-label="양식 이름"
        value={draft}
        className="h-7 w-44 px-2 font-medium"
        onFocus={(e) => e.currentTarget.select()}
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={finish}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          // 저장 단축키(Cmd/Ctrl 조합)를 누르면 고치던 이름부터 확정한다
          if (e.key === "Enter" || ((e.metaKey || e.ctrlKey) && e.code === "KeyS")) finish();
          else if (e.key === "Escape") setDraft(null);
        }}
      />
    );
  }

  return (
    <Button
      variant="ghost"
      size="sm"
      className="max-w-48 min-w-0 shrink justify-start"
      title={`${name} (눌러서 이름 바꾸기)`}
      onClick={() => setDraft(name)}
    >
      <span className="truncate">{name}</span>
      {dirty && (
        <span
          role="status"
          aria-label="저장하지 않은 변경 있음"
          className="size-1.5 shrink-0 rounded-full bg-foreground"
        />
      )}
    </Button>
  );
}

function LabelSizeButton() {
  const { widthDots, heightDots, dpi } = useDocStore((s) => s.doc.label);
  return (
    <Popover>
      <PopoverTrigger render={<Button variant="outline" size="sm" aria-label="라벨 크기" />}>
        <Ruler />
        <span className="tabular-nums">
          {dotsToMm(widthDots, dpi)} x {dotsToMm(heightDots, dpi)} mm
        </span>
        <span className="text-muted-foreground max-[1100px]:hidden">{dpi}dpi</span>
      </PopoverTrigger>
      <PopoverContent align="start">
        <PopoverTitle>라벨 크기</PopoverTitle>
        <LabelSizeForm />
      </PopoverContent>
    </Popover>
  );
}

function HistoryButtons() {
  const canUndo = useDocStore((s) => s.past.length > 0);
  const canRedo = useDocStore((s) => s.future.length > 0);
  const undo = useDocStore((s) => s.undo);
  const redo = useDocStore((s) => s.redo);
  return (
    <div className="flex shrink-0 items-center">
      <IconButton icon={Undo2} label="실행 취소" shortcut={UNDO_KEY} disabled={!canUndo} onClick={undo} />
      <IconButton icon={Redo2} label="다시 실행" shortcut={REDO_KEY} disabled={!canRedo} onClick={redo} />
    </div>
  );
}

const Divider = () => <Separator orientation="vertical" className="my-auto h-5 shrink-0" />;

export function TopBar() {
  return (
    <header className="flex h-11 shrink-0 items-center gap-2 border-b bg-background px-2">
      <DocName />
      <div className="flex shrink-0 items-center gap-1">
        <FileControls />
        <DataControls />
      </div>
      <Divider />
      <LabelSizeButton />
      <HistoryButtons />
      <div className="ml-auto flex min-w-0 items-center gap-2">
        {platform.capabilities.printers && <PrintControls />}
        <UpdateMenu />
      </div>
    </header>
  );
}

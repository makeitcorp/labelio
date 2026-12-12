import * as React from "react";
import { PanelRight, Redo2, Ruler, Undo2 } from "lucide-react";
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
        className="h-7 w-44 px-2 font-medium max-md:w-auto max-md:min-w-0 max-md:flex-1 max-md:basis-20"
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
      className="max-w-48 min-w-0 shrink justify-start max-md:max-w-none max-md:flex-1 max-md:basis-20"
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

const Divider = () => (
  <Separator orientation="vertical" className="my-auto h-5 shrink-0 max-lg:hidden" />
);

interface TopBarProps {
  /** 없으면 속성 패널이 늘 보이는 배치라 여닫는 버튼을 두지 않는다 */
  panel?: { open: boolean; onToggle: () => void };
}

/**
 * 한 줄에 다 안 들어가면 인쇄가 둘째 줄로 내려간다. 폰에서는 데이터도 함께 내려가고,
 * 라벨 크기와 저장 버튼은 속성 패널과 파일 메뉴에 같은 것이 있어 감춘다
 */
export function TopBar({ panel }: TopBarProps) {
  return (
    <header className="flex min-h-11 shrink-0 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-background px-2 py-1">
      <DocName />
      <div className="shrink-0 max-md:[&_button[aria-label=저장]]:hidden">
        <FileControls />
      </div>
      <div className="shrink-0 max-md:order-2">
        <DataControls />
      </div>
      <Divider />
      <div className="shrink-0 max-md:hidden">
        <LabelSizeButton />
      </div>
      <HistoryButtons />
      <div className="ml-auto flex min-w-0 items-center gap-2 max-lg:order-3 max-md:[&_[data-slot=select-trigger]]:w-24">
        {platform.capabilities.printers && <PrintControls />}
      </div>
      <div className="flex shrink-0 items-center max-lg:ml-auto max-md:order-1 max-md:ml-0">
        <UpdateMenu />
        {panel && (
          <IconButton
            icon={PanelRight}
            label={panel.open ? "속성 패널 닫기" : "속성 패널 열기"}
            aria-pressed={panel.open}
            variant={panel.open ? "secondary" : "ghost"}
            onClick={panel.onToggle}
          />
        )}
      </div>
    </header>
  );
}

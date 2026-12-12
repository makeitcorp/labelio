import * as React from "react";
import { Check, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { errorMessage } from "@/lib/error-message";
import { cn } from "@/lib/utils";
import { DEFAULT_FONT } from "@/model/defaults";
import { platform } from "@/platform";

let fontsCache: Promise<string[]> | null = null;

/** 글꼴 목록은 앱을 켠 동안 한 번만 읽는다. 실패하면 다음에 열 때 다시 시도한다 */
function loadFonts(): Promise<string[]> {
  fontsCache ??= platform.listFonts().catch((e: unknown) => {
    fontsCache = null;
    throw e;
  });
  return fontsCache;
}

function FontList({ value, onPick }: { value: string; onPick: (font: string) => void }) {
  const [fonts, setFonts] = React.useState<string[] | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const [query, setQuery] = React.useState("");

  React.useEffect(() => {
    let alive = true;
    loadFonts().then(
      (list) => alive && setFonts(list),
      (e: unknown) => {
        if (!alive) return;
        setFonts([]);
        setError(errorMessage(e, "글꼴 목록을 읽지 못했습니다"));
      },
    );
    return () => {
      alive = false;
    };
  }, []);

  const q = query.trim().toLowerCase();
  const all = fonts && [...new Set([value, DEFAULT_FONT, ...fonts])];
  const shown = all?.filter((f) => f.toLowerCase().includes(q));

  return (
    <>
      <Input
        autoFocus
        aria-label="글꼴 검색"
        placeholder="글꼴 검색"
        value={query}
        className="h-7 px-2"
        onChange={(e) => setQuery(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.nativeEvent.isComposing) return;
          if (e.key === "Enter" && q && shown?.[0]) onPick(shown[0]);
        }}
      />
      {error && <p className="text-xs text-destructive">{error}</p>}
      {!platform.capabilities.systemFonts && (
        <p className="text-xs text-muted-foreground">
          기본 글꼴만 나옵니다. 컴퓨터에 없는 글꼴은 다른 글꼴로 보입니다.
        </p>
      )}
      <div className="-mx-1 max-h-64 overflow-y-auto">
        {!shown && <p className="px-2 py-1 text-xs text-muted-foreground">불러오는 중...</p>}
        {shown?.length === 0 && (
          <p className="px-2 py-1 text-xs text-muted-foreground">찾는 글꼴이 없습니다</p>
        )}
        {shown?.map((font) => (
          <button
            key={font}
            type="button"
            aria-pressed={font === value}
            className="flex h-7 w-full items-center gap-1.5 rounded-md px-2 text-left text-sm outline-none [contain-intrinsic-size:auto_1.75rem] [content-visibility:auto] hover:bg-accent focus-visible:bg-accent"
            onClick={() => onPick(font)}
          >
            <span className="flex-1 truncate" style={{ fontFamily: `"${font}"` }}>
              {font}
            </span>
            <Check className={cn("size-3.5 shrink-0", font !== value && "invisible")} />
          </button>
        ))}
      </div>
    </>
  );
}

export function FontPicker({ value, onChange }: { value: string; onChange: (font: string) => void }) {
  const [open, setOpen] = React.useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label={`글꼴: ${value}`}
            className="w-full justify-between font-normal"
          />
        }
      >
        <span className="truncate">{value}</span>
        <ChevronDown className="text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64">
        <FontList
          value={value}
          onPick={(font) => {
            setOpen(false);
            if (font !== value) onChange(font);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

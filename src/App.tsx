import { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { EditorCanvas } from "./editor";
import { ConfirmProvider } from "./hooks/use-confirm";
import { useLayout } from "./hooks/use-media-query";
import { useShortcuts } from "./hooks/use-shortcuts";
import { ElementMenu, type MenuPoint, SelectionBar, SidePanel, Toolbox, TopBar } from "./panels";
import { PreviewPane } from "./preview";
import { UpdateNotice } from "./update";

export default function App() {
  useShortcuts();
  const layout = useLayout();
  const phone = layout === "phone";
  const [panelOpen, setPanelOpen] = useState(false);
  const [menuAt, setMenuAt] = useState<MenuPoint | null>(null);
  const togglePanel = () => setPanelOpen((open) => !open);
  const showPanel = layout === "wide" || panelOpen;

  return (
    <ConfirmProvider>
      <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
        <TopBar
          panel={layout === "tablet" ? { open: panelOpen, onToggle: togglePanel } : undefined}
        />
        <div className="flex min-h-0 flex-1 max-md:flex-col">
          {!phone && <Toolbox />}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <main className="min-h-0 flex-1 overflow-hidden bg-muted">
              <EditorCanvas onLongPress={setMenuAt} />
            </main>
            {/* 폰에서 패널까지 펴면 캔버스가 너무 낮아진다. 같은 동작이 패널에도 있다 */}
            {layout !== "wide" && !(phone && panelOpen) && <SelectionBar />}
          </div>
          {/* 캔버스를 덮지 않고 옆이나 아래로 밀어낸다. 접어도 없애지 않는 이유는
              미리보기가 표의 행 값을 문서에 채우는 일을 맡기 때문이다 */}
          <aside
            aria-label="속성 패널"
            className={cn(
              "flex shrink-0 flex-col bg-background max-md:h-[45%] max-md:border-t md:w-72 md:border-l xl:w-80",
              !showPanel && "hidden",
            )}
          >
            <div className="min-h-0 flex-1">
              <SidePanel preview={phone && <PreviewPane />} />
            </div>
            {/* 작은 창에서도 속성 칸이 남도록 미리보기가 차지할 높이를 막아 둔다 */}
            {!phone && (
              <div className="max-h-[50%] shrink-0 overflow-y-auto border-t">
                <PreviewPane />
              </div>
            )}
          </aside>
          {phone && (
            <div className="flex shrink-0 items-center gap-1 border-t bg-background p-1 pb-[max(0.25rem,env(safe-area-inset-bottom))]">
              <Toolbox />
              <Button
                variant={panelOpen ? "secondary" : "ghost"}
                aria-pressed={panelOpen}
                onClick={togglePanel}
              >
                <SlidersHorizontal />
                속성
              </Button>
            </div>
          )}
        </div>
      </div>
      <ElementMenu at={menuAt} onClose={() => setMenuAt(null)} />
      <UpdateNotice />
    </ConfirmProvider>
  );
}

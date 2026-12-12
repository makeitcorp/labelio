import { EditorCanvas } from "./editor";
import { ConfirmProvider } from "./hooks/use-confirm";
import { useShortcuts } from "./hooks/use-shortcuts";
import { SidePanel, Toolbox, TopBar } from "./panels";
import { PreviewPane } from "./preview";
import { UpdateNotice } from "./update";

export default function App() {
  useShortcuts();
  return (
    <ConfirmProvider>
      <div className="flex h-full min-w-0 flex-col overflow-hidden bg-background text-foreground">
        <TopBar />
        <div className="flex min-h-0 flex-1">
          <Toolbox />
          <main className="min-w-0 flex-1 overflow-hidden bg-muted">
            <EditorCanvas />
          </main>
          <aside className="flex w-72 shrink-0 flex-col border-l bg-background xl:w-80">
            <div className="min-h-0 flex-1">
              <SidePanel />
            </div>
            {/* 작은 창에서도 속성 칸이 남도록 미리보기가 차지할 높이를 막아 둔다 */}
            <div className="max-h-[50%] shrink-0 overflow-y-auto border-t">
              <PreviewPane />
            </div>
          </aside>
        </div>
      </div>
      <UpdateNotice />
    </ConfirmProvider>
  );
}

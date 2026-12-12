import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocStore } from "@/store/doc-store";
import { Layers } from "./layers";
import { Properties } from "./properties";

export function SidePanel() {
  const count = useDocStore((s) => s.doc.elements.length);
  return (
    <Tabs defaultValue="properties" className="h-full min-h-0 gap-0">
      <div className="shrink-0 border-b p-2">
        <TabsList className="w-full">
          <TabsTrigger value="properties">속성</TabsTrigger>
          <TabsTrigger value="layers">
            레이어
            {count > 0 && <span className="text-xs text-muted-foreground">{count}</span>}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="properties" className="min-h-0 overflow-y-auto p-3">
        <Properties />
      </TabsContent>
      <TabsContent value="layers" className="min-h-0 overflow-y-auto p-2">
        <Layers />
      </TabsContent>
    </Tabs>
  );
}

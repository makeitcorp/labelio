import type * as React from "react";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDocStore } from "@/store/doc-store";
import { Layers } from "./layers";
import { Properties } from "./properties";

/** preview를 주면 세 번째 탭에 넣는다. 세로가 짧아 아래에 따로 둘 자리가 없는 폰 배치용 */
export function SidePanel({ preview }: { preview?: React.ReactNode }) {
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
          {preview && <TabsTrigger value="preview">미리보기</TabsTrigger>}
        </TabsList>
      </div>
      <TabsContent value="properties" className="min-h-0 overflow-y-auto p-3">
        <Properties />
      </TabsContent>
      <TabsContent value="layers" className="min-h-0 overflow-y-auto p-2">
        <Layers />
      </TabsContent>
      {preview && (
        // 미리보기가 표의 행 값을 문서에 채우므로 가려져 있을 때도 살려 둔다
        <TabsContent value="preview" keepMounted className="min-h-0 overflow-y-auto">
          {preview}
        </TabsContent>
      )}
    </Tabs>
  );
}

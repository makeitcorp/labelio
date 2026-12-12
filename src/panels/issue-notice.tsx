import { TriangleAlert } from "lucide-react";
import { checkDoc } from "@/editor";
import { useAssetsVersion } from "@/editor/assets";
import { cn } from "@/lib/utils";
import type { LabelElement } from "@/model/types";
import { applyVars } from "@/model/vars";
import { useDocStore } from "@/store/doc-store";
import { visibleBounds } from "./bounds";
import { roomFor } from "./text-fit";

/** 글자가 길어서 나간 경우에만 권한다. 위치 때문에 나간 것은 줄여도 해결되지 않는다 */
function fitWouldHelp(el: LabelElement): boolean {
  if (el.type !== "text" || el.fit || el.width !== undefined) return false;
  const room = roomFor(el, useDocStore.getState().doc.label);
  return room > 0 && visibleBounds({ ...el, rotation: 0 }).width > room;
}

/** 고른 요소의 문제. 변수 미리보기 중이면 값을 채운 상태로 본다 */
export function IssueNotice({ elements }: { elements: LabelElement[] }) {
  const doc = useDocStore((s) => s.doc);
  const previewVars = useDocStore((s) => s.previewVars);
  // 글꼴이나 그림이 늦게 준비되면 결과가 달라진다
  useAssetsVersion();

  const picked = { ...doc, elements };
  const issues = checkDoc(previewVars ? applyVars(picked, previewVars) : picked);
  if (issues.length === 0) return null;

  const lines = [...new Set(issues.map((i) => i.message))];
  const suggestFit =
    elements.length === 1 && issues.some((i) => i.kind === "outside-label") && fitWouldHelp(elements[0]);

  return (
    <div
      role="status"
      className={cn(
        "flex gap-2 rounded-md border p-2 text-xs",
        issues.some((i) => i.blocking) ? "border-destructive/40 text-destructive" : "text-foreground",
      )}
    >
      <TriangleAlert className="mt-px size-3.5 shrink-0 text-destructive" />
      <div className="flex min-w-0 flex-col gap-0.5">
        {lines.map((line) => (
          <p key={line}>{line}</p>
        ))}
        {suggestFit && (
          <p className="text-muted-foreground">자동 줄임을 켜면 라벨 안에 맞게 글자를 줄입니다.</p>
        )}
      </div>
    </div>
  );
}

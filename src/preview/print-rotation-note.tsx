import type { LabelSize } from "@/model/types";

/** 미리보기는 디자인한 방향 그대로라, 프린터에서 다르게 나온다는 것을 알려 준다 */
export function PrintRotationNote({ label }: { label: LabelSize }) {
  if (!label.printRotation) return null;
  return (
    <p className="text-xs text-muted-foreground">
      프린터로는 {label.printRotation}° 돌려 보냅니다
    </p>
  );
}

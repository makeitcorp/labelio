import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalSpaceBetween,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalSpaceBetween,
  type LucideIcon,
} from "lucide-react";
import type { LabelElement } from "@/model/types";
import { useDocStore } from "@/store/doc-store";
import { alignElements, distributeElements, type Align, type Axis } from "./arrange";
import { visibleBounds } from "./bounds";
import { IconButton } from "./icon-button";

const ALIGNS: { align: Align; label: string; icon: LucideIcon }[] = [
  { align: "left", label: "왼쪽 맞춤", icon: AlignStartVertical },
  { align: "centerX", label: "가로 가운데 맞춤", icon: AlignCenterVertical },
  { align: "right", label: "오른쪽 맞춤", icon: AlignEndVertical },
  { align: "top", label: "위쪽 맞춤", icon: AlignStartHorizontal },
  { align: "centerY", label: "세로 가운데 맞춤", icon: AlignCenterHorizontal },
  { align: "bottom", label: "아래쪽 맞춤", icon: AlignEndHorizontal },
];

const DISTRIBUTES: { axis: Axis; label: string; icon: LucideIcon }[] = [
  { axis: "x", label: "가로 간격 같게", icon: AlignHorizontalSpaceBetween },
  { axis: "y", label: "세로 간격 같게", icon: AlignVerticalSpaceBetween },
];

/** 이미 맞춰져 있으면 실행 취소 기록을 남기지 않는다 */
function commitMoved(next: LabelElement[]) {
  const { doc, commit } = useDocStore.getState();
  const changed = next.some((el, i) => el.x !== doc.elements[i].x || el.y !== doc.elements[i].y);
  if (changed) commit({ ...doc, elements: next });
}

export function ArrangeButtons({ ids }: { ids: string[] }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-xs text-muted-foreground">
        {ids.length > 1 ? "선택한 요소끼리 맞춤" : "라벨에 맞춤"}
      </p>
      <div className="flex flex-wrap gap-0.5">
        {ALIGNS.map(({ align, label, icon }) => (
          <IconButton
            key={align}
            icon={icon}
            label={label}
            onClick={() => {
              const { doc } = useDocStore.getState();
              commitMoved(alignElements(doc.elements, ids, align, doc.label, visibleBounds));
            }}
          />
        ))}
        {ids.length > 1 &&
          DISTRIBUTES.map(({ axis, label, icon }) => (
            <IconButton
              key={axis}
              icon={icon}
              label={ids.length < 3 ? `${label} (세 개부터)` : label}
              disabled={ids.length < 3}
              onClick={() => {
                const { doc } = useDocStore.getState();
                commitMoved(distributeElements(doc.elements, ids, axis, visibleBounds));
              }}
            />
          ))}
      </div>
    </div>
  );
}

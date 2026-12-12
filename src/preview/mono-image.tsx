import type { MonoPreview } from "@/ipc/commands";
import { cn } from "@/lib/utils";

/** Rust가 만든 1비트 그림. 부드럽게 늘리면 인쇄와 달라 보이므로 픽셀 그대로 보여 준다 */
export function MonoImage({ preview, className }: { preview: MonoPreview; className?: string }) {
  return (
    <img
      src={preview.pngDataUrl}
      width={preview.width}
      height={preview.height}
      alt="1비트 미리보기"
      draggable={false}
      className={cn("border border-border [image-rendering:pixelated]", className)}
    />
  );
}

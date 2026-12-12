// Konva는 CSS 클래스를 못 쓰므로 테마 토큰 값을 읽어서 넘긴다
import { useEffect, useState } from "react";

function readColors() {
  const css = getComputedStyle(document.documentElement);
  const token = (name: string) => css.getPropertyValue(name).trim();
  return {
    selection: token("--selection") || token("--primary"),
    destructive: token("--destructive"),
    surface: token("--muted"),
    handle: token("--background"),
    muted: token("--muted-foreground"),
  };
}

export type CanvasColors = ReturnType<typeof readColors>;

export function useCanvasColors(): CanvasColors {
  const [colors, setColors] = useState(readColors);
  useEffect(() => {
    const observer = new MutationObserver(() => setColors(readColors()));
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["class", "style", "data-theme"],
    });
    return () => observer.disconnect();
  }, []);
  return colors;
}

import { useCallback, useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback(
    (onChange: () => void) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    [query],
  );
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(query).matches,
    () => false,
  );
}

// Tailwind의 lg, md와 같은 경계다. 브라우저가 없는 곳(테스트)에서는 데스크톱 배치로 본다
export type Layout = "wide" | "tablet" | "phone";

export function useLayout(): Layout {
  const compact = useMediaQuery("(width < 64rem)");
  const phone = useMediaQuery("(width < 48rem)");
  return phone ? "phone" : compact ? "tablet" : "wide";
}

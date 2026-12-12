// 그림과 글꼴은 늦게 준비된다. 준비되면 버전을 올려 화면을 다시 그리게 한다.
import { useEffect, useSyncExternalStore } from "react";
import type { TextElement } from "../model/types";

type ImageEntry =
  | { status: "loading"; promise: Promise<HTMLImageElement> }
  | { status: "ready"; image: HTMLImageElement; promise: Promise<HTMLImageElement> }
  | { status: "error"; promise: Promise<HTMLImageElement> };

const images = new Map<string, ImageEntry>();
const listeners = new Set<() => void>();
let version = 0;

function bump() {
  version += 1;
  for (const l of listeners) l();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export const assetsVersion = () => version;
export const useAssetsVersion = () => useSyncExternalStore(subscribe, assetsVersion);

export function loadImage(src: string): Promise<HTMLImageElement> {
  const cached = images.get(src);
  if (cached) return cached.promise;
  const promise = new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => {
      images.set(src, { status: "ready", image, promise });
      bump();
      resolve(image);
    };
    image.onerror = () => {
      images.set(src, { status: "error", promise });
      bump();
      reject(new Error("그림을 불러오지 못했습니다"));
    };
    image.src = src;
  });
  // 기다리는 곳이 없을 때(화면 표시) 처리되지 않은 거부로 남지 않게 한다
  promise.catch(() => {});
  images.set(src, { status: "loading", promise });
  return promise;
}

export function imageStatus(src: string): ImageEntry["status"] | "none" {
  return images.get(src)?.status ?? "none";
}

function peekImage(src: string): HTMLImageElement | null {
  const entry = images.get(src);
  return entry?.status === "ready" ? entry.image : null;
}

/** 이미 불러온 그림은 첫 렌더부터 돌려준다 (인쇄용 렌더링이 여기에 기댄다) */
export function useImage(src: string): HTMLImageElement | null {
  useEffect(() => {
    if (src) loadImage(src).catch(() => {});
  }, [src]);
  return useSyncExternalStore(subscribe, () => peekImage(src));
}

/** 이름에 공백이 없어도 숫자로 시작하면 따옴표 없이는 무시되므로 항상 감싼다 */
export function fontFamilyCss(family: string): string {
  return `"${family.replace(/["\\,]/g, "")}", sans-serif`;
}

export function fontStyleCss(el: Pick<TextElement, "italic" | "fontWeight">): string {
  return `${el.italic ? "italic" : "normal"} ${el.fontWeight}`;
}

const loadedFonts = new Set<string>();

/** 웹 글꼴이면 내려받기를 기다린다. 시스템 글꼴은 바로 끝난다 */
export async function loadFont(el: TextElement): Promise<void> {
  if (typeof document === "undefined" || !document.fonts) return;
  const key = `${fontStyleCss(el)} ${fontFamilyCss(el.fontFamily)} ${el.text}`;
  if (loadedFonts.has(key)) return;
  try {
    const faces = await document.fonts.load(
      `${fontStyleCss(el)} ${el.fontSize}px ${fontFamilyCss(el.fontFamily)}`,
      el.text,
    );
    if (loadedFonts.size > 1000) loadedFonts.clear();
    loadedFonts.add(key);
    if (faces.length > 0) bump();
  } catch {
    // 글꼴을 못 읽으면 대체 글꼴로 그린다
  }
}

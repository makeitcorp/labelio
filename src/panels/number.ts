export const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** "12.5", "12,5", " 12.5mm "을 받는다. 숫자가 아니면 null */
export function parseNumber(text: string): number | null {
  const cleaned = text.trim().replace(/\s*(mm|도트)$/i, "").replace(",", ".");
  if (cleaned === "") return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}

/** 숫자만 있는 입력을 정수로. 범위를 벗어나거나 숫자가 아니면 null */
export function parseIntIn(text: string, min: number, max: number): number | null {
  if (!/^\d+$/.test(text.trim())) return null;
  const n = Number(text);
  return n >= min && n <= max ? n : null;
}

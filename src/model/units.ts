export const dotsPerMm = (dpi: number) => dpi / 25.4;

/** ZT410(200dpi)과 님봇(203dpi)은 관례상 1mm = 8도트로 계산한다 */
export function mmToDots(mm: number, dpi: number): number {
  const perMm = dpi === 200 || dpi === 203 ? 8 : dpi === 300 ? 12 : dotsPerMm(dpi);
  return Math.round(mm * perMm);
}

export function dotsToMm(dots: number, dpi: number): number {
  const perMm = dpi === 200 || dpi === 203 ? 8 : dpi === 300 ? 12 : dotsPerMm(dpi);
  return Math.round((dots / perMm) * 100) / 100;
}

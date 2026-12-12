export interface FitResult {
  fontSize: number;
  /** 최소 크기로도 안 들어감 */
  overflow: boolean;
}

/**
 * min~max에서 들어가는 가장 큰 정수 크기. 재는 방법은 부르는 쪽이 넘긴다.
 * 행마다 부르므로 1도트씩 내려가지 않고 이분 탐색한다 (글자가 작아지면 덜 차지한다는 전제).
 */
export function fitFontSize(
  max: number,
  min: number,
  fits: (fontSize: number) => boolean,
): FitResult {
  const top = Math.max(1, Math.round(max));
  if (fits(top)) return { fontSize: top, overflow: false };
  let low = Math.max(1, Math.min(top, Math.round(min)));
  if (low === top || !fits(low)) return { fontSize: low, overflow: true };
  let high = top;
  while (high - low > 1) {
    const mid = (low + high) >> 1;
    if (fits(mid)) low = mid;
    else high = mid;
  }
  return { fontSize: low, overflow: false };
}

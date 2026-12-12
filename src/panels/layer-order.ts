/**
 * 레이어 목록의 틈 번호(화면 위에서부터 0)를 문서 배열의 새 위치로 바꾼다.
 * 목록은 배열을 뒤집은 것이고, 옮길 요소를 먼저 뺀 뒤 넣는 reorder 기준의 위치다.
 */
export function dropIndex(count: number, from: number, gap: number): number {
  const insertAt = count - gap;
  return insertAt > from ? insertAt - 1 : insertAt;
}

/**
 * ids를 한 칸 앞(배열 뒤쪽)이나 뒤로 옮긴다. 여러 개면 서로의 순서를 지키고,
 * 이미 끝에 붙어 있는 것은 그대로 둔다. 달라진 것이 없으면 받은 배열을 그대로 돌려준다.
 */
export function stepOrder<T extends { id: string }>(
  items: T[],
  ids: string[],
  direction: "forward" | "backward",
): T[] {
  const next = [...items];
  const step = direction === "forward" ? 1 : -1;
  const start = direction === "forward" ? next.length - 2 : 1;
  let changed = false;
  for (let i = start; i >= 0 && i < next.length; i -= step) {
    const ahead = next[i + step];
    if (!ids.includes(next[i].id) || ids.includes(ahead.id)) continue;
    next[i + step] = next[i];
    next[i] = ahead;
    changed = true;
  }
  return changed ? next : items;
}

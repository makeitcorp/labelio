/**
 * 레이어 목록의 틈 번호(화면 위에서부터 0)를 문서 배열의 새 위치로 바꾼다.
 * 목록은 배열을 뒤집은 것이고, 옮길 요소를 먼저 뺀 뒤 넣는 reorder 기준의 위치다.
 */
export function dropIndex(count: number, from: number, gap: number): number {
  const insertAt = count - gap;
  return insertAt > from ? insertAt - 1 : insertAt;
}

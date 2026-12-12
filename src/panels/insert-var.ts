// 「열 넣기」 계산. 화면과 떼어 순수 함수로 둔다.
import { resolveColumns } from "@/model/data";
import type { MergeSettings } from "@/model/types";

/** 고른 글자 자리를 넣을 글자로 바꾸고 새 커서 위치를 돌려준다. 커서를 둔 적이 없으면 맨 끝에 넣는다 */
export function insertAt(
  text: string,
  selection: { start: number; end: number } | null,
  token: string,
): { text: string; caret: number } {
  const start = Math.min(selection?.start ?? text.length, text.length);
  const end = Math.min(Math.max(selection?.end ?? start, start), text.length);
  return { text: text.slice(0, start) + token + text.slice(end), caret: start + token.length };
}

/**
 * 열을 넣을 때 쓸 변수 이름. 보통은 열 이름 그대로다.
 * 그 이름이 이미 다른 열에 연결돼 있거나 열 이름에 중괄호가 있으면 이름만으로는 값이 찾아지지 않으므로,
 * 이 열에 닿는 변수를 쓰거나 새 이름과 연결을 만든다.
 */
export function variableForColumn(
  column: string,
  columns: string[],
  usedVars: string[],
  merge: MergeSettings | undefined,
): { name: string; merge?: MergeSettings } {
  const reaches = (name: string) => resolveColumns([name], columns, merge)[name] === column;
  const plain = column.replace(/[{}\s]+/g, " ").trim() || "열";
  if (reaches(plain)) return { name: plain };
  const existing = usedVars.find(reaches);
  if (existing) return { name: existing };

  let name = plain;
  for (let n = 2; usedVars.includes(name) || columns.some((c) => c !== column && c.trim() === name); n++) {
    name = `${plain} ${n}`;
  }
  return {
    name,
    merge: { ...merge, columnOf: { ...merge?.columnOf, [name]: column } },
  };
}

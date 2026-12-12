export const LABEL_EXT = ".labelio.json";

/** 양식 이름을 파일 이름으로 쓸 수 있게 바꾼다 (Windows 금지 문자 기준) */
export function safeFileName(name: string): string {
  const cleaned = name
    // eslint-disable-next-line no-control-regex
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .trim()
    .replace(/\.+$/, "");
  return cleaned || "라벨";
}

/** 경로에서 확장자를 뺀 파일 이름 */
export function fileTitle(path: string): string {
  const base = path.split(/[\\/]/).pop() ?? path;
  return base.replace(/(\.labelio)?\.json$/i, "") || base;
}

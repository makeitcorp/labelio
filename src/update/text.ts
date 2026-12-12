import { errorMessage } from "@/lib/error-message";

const NOTES_MAX_LINES = 4;
const NOTES_MAX_CHARS = 200;

/** 릴리스 노트(마크다운)를 알림에 넣을 몇 줄짜리 글로 줄인다 */
export function summarizeNotes(notes: string): string {
  const lines = notes
    .split(/\r?\n/)
    .map((line) =>
      line
        .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
        .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
        .replace(/^\s*#+\s*/, "")
        .replace(/^\s*[-*+]\s+/, "- ")
        .replace(/\*\*|__|`/g, "")
        .trim(),
    )
    .filter(Boolean);
  const text = lines.slice(0, NOTES_MAX_LINES).join("\n");
  const cut = lines.length > NOTES_MAX_LINES || text.length > NOTES_MAX_CHARS;
  return cut ? `${text.slice(0, NOTES_MAX_CHARS).trimEnd()}...` : text;
}

/** 플러그인은 영어 문장을 던진다. 사용자가 할 일을 알 수 있는 한국어로 바꾼다 */
export function updateErrorText(error: unknown, fallback: string): string {
  const raw = errorMessage(error, "");
  if (/[가-힣]/.test(raw)) return raw;
  // 이전 앱이 옮겨진 위치가 들어 있어 원문을 보여 줘야 사용자가 되찾을 수 있다
  const left = /previous app, which was left at (.+)$/i.exec(raw);
  if (left) return `설치에 실패했고 이전 앱을 제자리로 돌리지 못했습니다. 이전 앱 위치: ${left[1]}`;
  if (/authentication failed/i.test(raw)) return "관리자 인증이 취소되어 설치하지 않았습니다.";
  if (/signature|minisign|signed for version/i.test(raw)) {
    return "내려받은 파일의 서명이 맞지 않아 설치하지 않았습니다.";
  }
  if (/valid release json|\b404\b/i.test(raw)) {
    return "업데이트 정보를 찾지 못했습니다. 아직 배포된 버전이 없을 수 있습니다.";
  }
  if (/platform/i.test(raw)) return "이 컴퓨터에 맞는 업데이트 파일이 없습니다.";
  if (/error sending request|timed? ?out|dns|connect|network/i.test(raw)) {
    return "업데이트 서버에 연결하지 못했습니다. 인터넷 연결을 확인해 주세요.";
  }
  if (/permission|access is denied|same mount point|read-only|os error (5|13|30)\b/i.test(raw)) {
    return "앱이 있는 폴더에 쓸 권한이 없습니다. 앱을 응용 프로그램 폴더로 옮긴 뒤 다시 시도해 주세요.";
  }
  return fallback;
}

export function progressPercent(received: number, total: number | null): number | null {
  if (!total) return null;
  return Math.min(100, Math.floor((received / total) * 100));
}

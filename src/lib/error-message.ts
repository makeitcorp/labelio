/**
 * `catch`로 받은 값에서 사용자에게 보여 줄 메시지를 뽑는다.
 * Tauri 명령은 Error가 아니라 문자열을 던지므로 `e.message`만 보면 빈 값이 된다.
 */
export function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message) return error.message;
  if (typeof error === 'string' && error) return error;
  // 응답 JSON({ message })이나 그 비슷한 평범한 객체를 그대로 던진 경우
  if (typeof error === 'object' && error !== null && 'message' in error) {
    const message = (error as { message: unknown }).message;
    if (typeof message === 'string' && message) return message;
    if (Array.isArray(message) && typeof message[0] === 'string' && message[0]) return message[0];
  }
  return fallback;
}

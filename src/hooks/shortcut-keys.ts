export type Shortcut =
  | "delete"
  | "undo"
  | "redo"
  | "duplicate"
  | "copy"
  | "cut"
  | "paste"
  | "selectAll"
  | "deselect";

type KeyInfo = Pick<KeyboardEvent, "key" | "code" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey">;

/** 한글 자판 상태에서는 key가 자모로 올 수 있어 그때는 자판 위치(code)로 본다 */
export function letterOf(e: Pick<KeyboardEvent, "key" | "code">): string {
  if (/^[a-z]$/i.test(e.key)) return e.key.toLowerCase();
  if (e.key.length === 1 && e.key.charCodeAt(0) > 127) {
    return /^Key([A-Z])$/.exec(e.code)?.[1].toLowerCase() ?? "";
  }
  return "";
}

export function shortcutOf(e: KeyInfo): Shortcut | null {
  if (e.altKey) return null;
  if (!e.metaKey && !e.ctrlKey) {
    if (e.key === "Delete" || e.key === "Backspace") return "delete";
    if (e.key === "Escape") return "deselect";
    return null;
  }
  const letter = letterOf(e);
  if (letter === "z") return e.shiftKey ? "redo" : "undo";
  if (e.shiftKey) return null;
  switch (letter) {
    case "y":
      return "redo";
    case "d":
      return "duplicate";
    case "c":
      return "copy";
    case "x":
      return "cut";
    case "v":
      return "paste";
    case "a":
      return "selectAll";
    default:
      return null;
  }
}

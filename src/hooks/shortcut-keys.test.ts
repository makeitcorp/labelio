import { expect, it } from "vitest";
import { shortcutOf } from "./shortcut-keys";

const key = (k: string, mods: Partial<Parameters<typeof shortcutOf>[0]> = {}) =>
  shortcutOf({ key: k, code: "", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false, ...mods });

it("단축키를 구분한다", () => {
  expect(key("Delete")).toBe("delete");
  expect(key("Backspace")).toBe("delete");
  expect(key("z")).toBeNull();
  expect(key("z", { metaKey: true })).toBe("undo");
  expect(key("Z", { ctrlKey: true, shiftKey: true })).toBe("redo");
  expect(key("d", { ctrlKey: true })).toBe("duplicate");
  expect(key("s", { metaKey: true })).toBeNull();
});

it("한글 자판에서는 자판 위치로 알아본다", () => {
  expect(key("ㅋ", { ctrlKey: true, code: "KeyZ" })).toBe("undo");
});

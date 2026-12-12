import { describe, expect, it, vi } from "vitest";
import type { Answer } from "@/hooks/use-confirm";
import { memoryPlatform } from "@/platform/memory";
import { createCloseGuard } from "./close-guard";

function setup(answer: Answer, { saves = true, dirty = true } = {}) {
  const state = { dirty };
  const ask = vi.fn(async () => answer);
  const save = vi.fn(async () => {
    if (saves) state.dirty = false;
  });
  const platform = memoryPlatform();
  const guard = createCloseGuard({ hasUnsaved: () => state.dirty, ask, save });
  const stop = platform.onCloseRequest(guard);
  return { ask, save, stop, platform };
}

describe("창 닫기", () => {
  it("바꾼 내용이 없으면 묻지 않고 닫는다", async () => {
    const t = setup("cancel", { dirty: false });
    expect(await t.platform.requestClose()).toBe(true);
    expect(t.ask).not.toHaveBeenCalled();
  });

  it("취소하면 닫지도 저장하지도 않는다", async () => {
    const t = setup("cancel");
    expect(await t.platform.requestClose()).toBe(false);
    expect(t.save).not.toHaveBeenCalled();
  });

  it("저장하지 않고 닫기", async () => {
    const t = setup("alt");
    expect(await t.platform.requestClose()).toBe(true);
    expect(t.save).not.toHaveBeenCalled();
  });

  it("저장하고 닫기. 저장하지 못했으면 닫지 않는다", async () => {
    expect(await setup("confirm").platform.requestClose()).toBe(true);
    const failed = setup("confirm", { saves: false });
    expect(await failed.platform.requestClose()).toBe(false);
    expect(failed.save).toHaveBeenCalledTimes(1);
    // 실패한 뒤에도 다시 물을 수 있다
    await failed.platform.requestClose();
    expect(failed.ask).toHaveBeenCalledTimes(2);
  });

  it("묻는 동안 또 닫아도 한 번만 묻는다", async () => {
    const t = setup("alt");
    const results = await Promise.all([t.platform.requestClose(), t.platform.requestClose()]);
    expect(results).toEqual([true, false]);
    expect(t.ask).toHaveBeenCalledTimes(1);
  });

  it("그만 들으면 바로 닫힌다", async () => {
    const t = setup("cancel");
    t.stop();
    expect(await t.platform.requestClose()).toBe(true);
  });
});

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

describe("저장되지 않는 데이터 표", () => {
  const withTable = (answer: Answer, dirty: boolean) => {
    const ask = vi.fn(async () => answer);
    const platform = memoryPlatform();
    platform.onCloseRequest(
      createCloseGuard({ hasUnsaved: () => dirty, hasLooseTable: () => true, ask, save: vi.fn() }),
    );
    return { ask, platform };
  };

  it("라벨은 저장했어도 표가 있으면 닫기 전에 알린다", async () => {
    const stay = withTable("cancel", false);
    expect(await stay.platform.requestClose()).toBe(false);
    expect(stay.ask).toHaveBeenCalledWith(expect.objectContaining({ confirmText: "닫기" }));
    expect(await withTable("confirm", false).platform.requestClose()).toBe(true);
  });

  it("라벨도 안 저장했으면 한 번만 묻고 표 이야기를 같이 한다", async () => {
    const t = withTable("alt", true);
    expect(await t.platform.requestClose()).toBe(true);
    expect(t.ask).toHaveBeenCalledTimes(1);
    expect(t.ask).toHaveBeenCalledWith(
      expect.objectContaining({ description: expect.stringContaining("데이터 표") }),
    );
  });
});

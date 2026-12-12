import { beforeEach, describe, expect, it, vi } from "vitest";
import type { FoundUpdate } from "./api";
import { progressPercent, summarizeNotes, updateErrorText } from "./text";
import { createUpdater, isNoticeVisible } from "./updater";

function setup() {
  const update = {
    version: "0.2.0",
    notes: "고침",
    download: vi.fn<FoundUpdate["download"]>(async (onProgress) => onProgress(50, 100)),
    install: vi.fn(async () => {}),
    close: vi.fn(async () => {}),
  };
  const api = {
    check: vi.fn<() => Promise<FoundUpdate | null>>(async () => update),
    relaunch: vi.fn(async () => {}),
  };
  const notify = { info: vi.fn(), error: vi.fn() };
  const updater = createUpdater({ api, notify });
  const step = () => updater.store.getState().phase.step;
  const visible = () => isNoticeVisible(updater.store.getState());
  return { update, api, notify, updater, step, visible };
}

const yes = async () => true;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("확인", () => {
  it("새 버전이 있으면 알리고, 누르기 전에는 내려받지 않는다", async () => {
    const t = setup();
    await t.updater.check(false);
    expect(t.step()).toBe("available");
    expect(t.visible()).toBe(true);
    expect(t.update.download).not.toHaveBeenCalled();
  });

  it("자동 확인은 최신이어도 실패해도 조용하다", async () => {
    const t = setup();
    t.api.check.mockResolvedValueOnce(null).mockRejectedValueOnce("404");
    await t.updater.check(false);
    await t.updater.check(false);
    expect(t.step()).toBe("idle");
    expect(t.notify.info).not.toHaveBeenCalled();
    expect(t.notify.error).not.toHaveBeenCalled();
  });

  it("수동 확인은 최신 버전과 오류를 알린다", async () => {
    const t = setup();
    t.api.check.mockResolvedValueOnce(null).mockRejectedValueOnce("error sending request for url");
    await t.updater.check(true);
    expect(t.notify.info).toHaveBeenCalledWith("최신 버전입니다");
    await t.updater.check(true);
    expect(t.notify.error).toHaveBeenCalledWith(expect.stringContaining("인터넷 연결"));
  });

  it("자동 확인 중에 누르면 한 번만 확인하고 결과를 알린다", async () => {
    const t = setup();
    t.api.check.mockResolvedValueOnce(null);
    const auto = t.updater.check(false);
    await t.updater.check(true);
    await auto;
    expect(t.api.check).toHaveBeenCalledTimes(1);
    expect(t.notify.info).toHaveBeenCalledWith("최신 버전입니다");
  });

  it("「나중에」를 누른 버전은 자동으로 다시 안 뜨고, 직접 확인하면 뜬다", async () => {
    const t = setup();
    await t.updater.check(false);
    t.updater.later();
    expect(t.visible()).toBe(false);
    await t.updater.check(false);
    expect(t.visible()).toBe(false);
    await t.updater.check(true);
    expect(t.visible()).toBe(true);
  });

  it("다시 확인하다 실패해도 찾아 둔 버전은 남는다", async () => {
    const t = setup();
    await t.updater.check(false);
    t.api.check.mockRejectedValueOnce("timeout");
    await t.updater.check(true);
    expect(t.step()).toBe("available");
  });
});

describe("내려받기와 다시 시작", () => {
  it("내려받기만 하고 설치는 다시 시작을 누를 때 한다", async () => {
    const t = setup();
    await t.updater.check(false);
    await t.updater.download();
    expect(t.step()).toBe("ready");
    expect(t.update.install).not.toHaveBeenCalled();
    await t.updater.installAndRestart(yes);
    expect(t.update.install).toHaveBeenCalledTimes(1);
    expect(t.api.relaunch).toHaveBeenCalledTimes(1);
  });

  it("확인에서 취소하면 설치도 하지 않는다", async () => {
    const t = setup();
    await t.updater.check(false);
    await t.updater.download();
    await t.updater.installAndRestart(async () => false);
    expect(t.update.install).not.toHaveBeenCalled();
    expect(t.step()).toBe("ready");
  });

  it("내려받기가 실패하면 이유를 보여 주고 다시 받을 수 있다", async () => {
    const t = setup();
    await t.updater.check(false);
    t.update.download.mockRejectedValueOnce("invalid signature");
    await t.updater.download();
    expect(t.updater.store.getState().phase).toMatchObject({
      step: "available",
      error: expect.stringContaining("서명"),
    });
    await t.updater.download();
    expect(t.step()).toBe("ready");
  });

  it("설치 뒤 다시 시작만 실패했으면 다시 눌러도 또 설치하지 않는다", async () => {
    const t = setup();
    await t.updater.check(false);
    await t.updater.download();
    t.api.relaunch.mockRejectedValueOnce("fail");
    await t.updater.installAndRestart(yes);
    expect(t.updater.store.getState().phase).toMatchObject({
      step: "ready",
      error: expect.stringContaining("직접"),
    });
    await t.updater.installAndRestart(yes);
    expect(t.update.install).toHaveBeenCalledTimes(1);
    expect(t.api.relaunch).toHaveBeenCalledTimes(2);
  });
});

describe("문구", () => {
  it("릴리스 노트에서 마크다운 기호를 빼고 줄인다", () => {
    expect(summarizeNotes("## 바뀐 것\n\n* **바코드** 추가 ([#1](https://example.com))")).toBe(
      "바뀐 것\n- 바코드 추가 (#1)",
    );
    expect(summarizeNotes("a\nb\nc\nd\ne")).toBe("a\nb\nc\nd...");
    expect(summarizeNotes("")).toBe("");
  });

  it("오류를 한국어로 바꾸고 모르는 것은 기본 문구를 쓴다", () => {
    expect(updateErrorText("Could not fetch a valid release JSON from the remote", "기본")).toContain(
      "업데이트 정보를 찾지 못했습니다",
    );
    expect(
      updateErrorText(
        "failed to install the update and to restore the previous app, which was left at /tmp/x",
        "기본",
      ),
    ).toContain("/tmp/x");
    expect(updateErrorText(new Error("???"), "기본")).toBe("기본");
  });

  it("전체 크기를 모르면 퍼센트를 내지 않는다", () => {
    expect(progressPercent(50, 200)).toBe(25);
    expect(progressPercent(50, null)).toBeNull();
  });
});

it("Tauri 밖에서 불러와도 죽지 않고 자동 확인을 하지 않는다", async () => {
  const { canAutoCheck, appVersion } = await import("./api");
  expect(canAutoCheck()).toBe(false);
  expect(await appVersion()).toBeNull();
  expect(await import(".")).toHaveProperty("UpdateNotice");
});

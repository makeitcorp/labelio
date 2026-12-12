// 웹(WASM)이 데스크톱과 같은 결과를 내는지 본다. 기대값은 labelio-core/tests/parity.rs가 만든다.
// WASM을 빌드하지 않았으면 건너뛴다. CI는 빌드한 뒤에 돌린다
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";

const out = new URL("../../../src/platform/wasm/", import.meta.url);
const built = existsSync(new URL("labelio_wasm_bg.wasm", out));
const { cases } = JSON.parse(readFileSync(new URL("parity.json", import.meta.url), "utf8"));

/** 바이트를 parity.json과 같은 base64로 바꾼다 */
const plain = (value) =>
  JSON.parse(
    JSON.stringify(value, (_, v) =>
      v instanceof Uint8Array ? Buffer.from(v).toString("base64") : v,
    ),
  );

describe.skipIf(!built)("labelio-wasm", async () => {
  if (!built) return;
  const wasm = await import(new URL("labelio_wasm.js", out).href);
  wasm.initSync({ module: readFileSync(new URL("labelio_wasm_bg.wasm", out)) });

  test.each(cases)("데스크톱과 같은 결과: $name", ({ call, args, result }) => {
    const given = call === "readTable" ? [Buffer.from(args[0], "base64"), ...args.slice(1)] : args;
    let actual;
    try {
      actual = { ok: plain(wasm[call](...given)) };
    } catch (e) {
      expect(e).toBeInstanceOf(Error);
      actual = { error: e.message };
    }
    expect(actual).toEqual(result);
  });

  test("프린터 설정을 정리하고 거절한다", () => {
    const given = { language: "tspl", dpi: 203, media: { kind: undefined }, options: {} };
    expect(wasm.checkLanguage(given)).toEqual({ language: "tspl", dpi: 203 });
    expect(() => wasm.checkLanguage({ ...given, media: { kind: "gap" } })).toThrow("길이");
    expect(() => wasm.checkLanguage({ ...given, dpi: 72 })).toThrow("72dpi");
  });

  test("상태를 나눠 묻는다", () => {
    const session = wasm.startStatus("tspl");
    expect(session.next()).toEqual({
      write: Uint8Array.of(0x1b, 0x21, 0x3f),
      timeoutMs: 3000,
      status: null,
    });
    const step = session.next(Uint8Array.of(4), 12.5);
    expect(step.timeoutMs).toBeNull();
    expect(step.status).toMatchObject({ online: true, ready: false, paperOut: true });
    session.free();

    const answer = (received) => {
      const s = wasm.startStatus("tspl");
      s.next();
      return s.next(received).status;
    };
    expect(answer(null).message).toContain("응답하지 않습니다");
    expect(answer(new Uint8Array()).message).toContain("끊겼습니다");
    expect(() => wasm.startStatus("없음")).toThrow("없음");
  });
});

import { describe, expect, it } from "vitest";
import type { Capabilities, DriverList, FieldDef, PrinterProfile } from "@/ipc/commands";
import { autoName, profileFromFound,
  canAskStatus,
  describeProfile,
  exportTargetFor,
  formFrom,
  newForm,
  parseForm,
  readProfiles,
  withLanguage,
  withTransport,
  fileOutput,
  transportsFor,
} from "./profile";

const field = (f: Partial<FieldDef> & Pick<FieldDef, "key" | "label" | "kind">): FieldDef => ({
  required: true,
  default: null,
  placeholder: null,
  min: null,
  max: null,
  choices: [],
  ...f,
});
const caps = (c: Partial<Capabilities>): Capabilities => ({
  dpi: [203, 300],
  status: false,
  copies: true,
  mediaKinds: [],
  gapLength: false,
  density: null,
  speed: null,
  exportExtension: "a",
  experimental: false,
  ...c,
});
const drivers: DriverList = {
  languages: [
    { id: "a", name: "언어A", capabilities: caps({ status: true }), options: [] },
    {
      id: "b",
      name: "언어B",
      capabilities: caps({
        dpi: [300],
        mediaKinds: ["gap", "continuous"],
        gapLength: true,
        density: { min: 0, max: 15 },
        experimental: true,
      }),
      options: [
        field({
          key: "mode",
          label: "방식",
          kind: "select",
          required: false,
          default: "x",
          choices: [{ value: "x", label: "엑스" }],
        }),
      ],
    },
  ],
  transports: [
    {
      id: "net",
      name: "네트워크",
      bidirectional: true,
      fields: [
        field({ key: "host", label: "주소", kind: "text" }),
        field({ key: "port", label: "포트", kind: "number", default: 9100, min: 1, max: 65535 }),
      ],
    },
    {
      id: "out",
      name: "파일",
      bidirectional: false,
      fields: [field({ key: "path", label: "파일", kind: "file" })],
    },
  ],
};
const profile: PrinterProfile = {
  id: "p",
  name: "예시",
  language: "a",
  transport: { kind: "net", host: "192.0.2.10", port: 9100 },
  dpi: 203,
};
const [langA, langB] = drivers.languages;
const [, out] = drivers.transports;

describe("폼", () => {
  it("칸 정의의 기본값으로 시작하고, 숫자 칸은 숫자로 저장한다", () => {
    const form = newForm(drivers);
    expect(form.transport).toEqual({ host: "", port: "9100" });
    const filled = { ...form, name: " 예시 ", transport: { host: " 192.0.2.10 ", port: "9100" } };
    const { id: _, ...expected } = profile;
    expect(parseForm(drivers, filled)).toEqual({ ...expected, media: undefined, options: undefined });
  });

  it("저장한 프로필을 열어 그대로 저장하면 같다", () => {
    const b: PrinterProfile = {
      ...profile,
      language: "b",
      dpi: 300,
      media: { kind: "gap", gapMm: 2.5, density: 0 },
      options: { mode: "x" },
    };
    for (const p of [profile, b]) {
      expect({ id: p.id, ...parseForm(drivers, formFrom(drivers, p)) }).toEqual(p);
    }
  });

  it("빠지거나 범위를 벗어난 값을 칸 이름과 함께 거절한다", () => {
    const form = formFrom(drivers, profile);
    const transport = (t: Record<string, string>) => () =>
      parseForm(drivers, { ...form, transport: { ...form.transport, ...t } });
    expect(transport({ host: "" })).toThrow("주소");
    expect(transport({ port: "70000" })).toThrow("1~65535");
    expect(transport({ port: "91.5" })).toThrow("포트");
    expect(() => parseForm(drivers, { ...form, dpi: 250 })).toThrow("해상도");
    expect(() => parseForm(drivers, { ...form, language: "없음" })).toThrow("언어");
    expect(() => parseForm(drivers, { ...form, transportKind: "없음" })).toThrow("연결");
  });

  it("이름을 비우면 주소를 이름으로 쓴다", () => {
    const form = { ...formFrom(drivers, profile), name: " " };
    expect(parseForm(drivers, form).name).toBe("192.0.2.10");
    expect(autoName(drivers, { ...form, transport: {} })).not.toBe("");
  });

  it("찾은 프린터는 모델명으로 등록하고, 같은 이름이 있으면 번호를 붙인다", () => {
    const found = { host: "192.0.2.10", model: "ZT410", language: "zpl", dpi: 203 };
    expect(profileFromFound(found, [])).toMatchObject({
      id: "",
      name: "ZT410",
      transport: { kind: "tcp", host: "192.0.2.10", port: 9100 },
    });
    expect(profileFromFound(found, ["ZT410", "ZT410 2"]).name).toBe("ZT410 3");
  });

  it("언어를 바꾸면 해상도와 추가 설정이 그 언어에 맞춰진다", () => {
    const b = withLanguage(formFrom(drivers, profile), langB);
    expect(b).toMatchObject({ dpi: 300, options: { mode: "x" }, transport: { host: "192.0.2.10" } });
    const gap = { ...b, media: { ...b.media, kind: "gap" as const } };
    expect(() => parseForm(drivers, gap)).toThrow("mm");
    const full = { ...gap, media: { ...gap.media, gapMm: "2", density: "16" } };
    expect(() => parseForm(drivers, full)).toThrow("농도");
    expect(withLanguage(full, langA).media).toEqual({ kind: "", gapMm: "", density: "", speed: "" });
    const roll = { ...full, media: { ...full.media, kind: "continuous" as const, density: "" } };
    expect(parseForm(drivers, roll).media).toEqual({ kind: "continuous" });
  });

  it("연결을 바꾸면 그 연결의 칸만 남는다", () => {
    const form = withTransport(formFrom(drivers, profile), out);
    expect(form.transport).toEqual({ path: "" });
    expect(() => parseForm(drivers, form)).toThrow("파일");
  });
});

describe("등록부로 판단", () => {
  const toFile = { ...profile, transport: { kind: "out", path: "label.out" } };
  it("상태는 언어와 연결이 모두 될 때만 묻는다", () => {
    expect(canAskStatus(drivers, profile)).toBe(true);
    expect(canAskStatus(drivers, toFile)).toBe(false);
    expect(canAskStatus(drivers, { ...profile, language: "b" })).toBe(false);
    expect(canAskStatus(null, profile)).toBe(false);
  });
  it("파일에 쓰는 연결을 알아본다", () => {
    expect([fileOutput(drivers, toFile), fileOutput(drivers, profile)]).toEqual(["path", null]);
    const web = {
      ...drivers,
      transports: [{ id: "download", name: "", bidirectional: false, fields: [], toFile: true }],
    };
    expect(fileOutput(web, { ...profile, transport: { kind: "download" } })).toBe("download");
  });

  it("언어가 연결을 가리면 그 안에서만 고른다", () => {
    const [language] = drivers.languages;
    expect(transportsFor(drivers, language)).toBe(drivers.transports);
    const only = { ...language, transports: [drivers.transports[1].id] };
    expect(transportsFor(drivers, only)).toEqual([drivers.transports[1]]);
  });
  it("모르는 언어와 연결은 id로 보여 준다", () => {
    expect(describeProfile(drivers, profile)).toBe("언어A, 네트워크 192.0.2.10:9100, 203dpi");
    const unknown = { ...profile, language: "새것", transport: { kind: "ble" } };
    expect(describeProfile(drivers, unknown)).toBe("새것, ble, 203dpi");
  });
  it("프린터 없이 저장할 때 200dpi 라벨은 203dpi로 본다", () => {
    expect(exportTargetFor(langA, 200)).toEqual({ language: "a", dpi: 203 });
    expect(() => exportTargetFor(langB, 600)).toThrow("600dpi");
  });
});

describe("readProfiles", () => {
  it("옛 모양을 새 모양으로 읽고 못 쓰는 값은 버린다", () => {
    const old = { id: "p", name: "예시", driver: "zpl_tcp", host: "192.0.2.10", port: 9100, dpi: 203 };
    expect(readProfiles([old, null, "x", { name: "id 없음" }])).toEqual([
      { ...profile, language: "zpl", transport: { kind: "tcp", host: "192.0.2.10", port: 9100 } },
    ]);
    expect(readProfiles(undefined)).toEqual([]);
  });
  it("칸이 빠져도 화면이 쓸 수 있는 모양이다", () => {
    const [p] = readProfiles([{ id: "p" }]);
    expect(describeProfile(drivers, p)).toContain("모름");
    expect(() => formFrom(drivers, p)).not.toThrow();
  });
});

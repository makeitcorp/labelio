import type { WebTransport } from "./connection";
import { download } from "./files";

export const downloadTransport = (hasDevices: boolean): WebTransport<null> => ({
  info: {
    id: "download",
    name: "명령 파일 내려받기",
    bidirectional: false,
    fields: [],
    toFile: true,
    note: hasDevices
      ? null
      : "이 브라우저에서는 프린터 연결을 쓸 수 없습니다. 편집과 파일 저장은 됩니다. 바로 인쇄하려면 크롬이나 데스크톱 앱을 써 주세요.",
  },
  request: async () => null,
  restore: async () => null,
  describe: () => ({}),
  open: async (_device, _values, { name }) => {
    const parts: BlobPart[] = [];
    return {
      write: async (data) => void parts.push(Uint8Array.from(data)),
      read: async () => new Uint8Array(),
      close: async () => download(name, parts),
      abort: async () => {},
    };
  },
});

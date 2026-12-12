// Rust core(labelio-core)를 브라우저에서 부르는 입구. 흑백 변환과 명령은 데스크톱과 같은 코드가 만든다
type WasmModule = typeof import("../wasm/labelio_wasm");
export type Wasm = Omit<WasmModule, "default">;

// 파일이 없어도 데스크톱 빌드와 테스트가 되게 import 대신 glob을 쓴다. `npm run build:wasm`이 만든다
const files = import.meta.glob<WasmModule>("../wasm/labelio_wasm.js");

let loading: Promise<Wasm> | null = null;

export function loadWasm(): Promise<Wasm> {
  loading ??= (async () => {
    const [load] = Object.values(files);
    if (!load) throw new Error("이 빌드에는 변환 프로그램이 없습니다. npm run build:wasm을 먼저 실행해 주세요.");
    const module = await load();
    await module.default();
    return module;
  })().catch((e: unknown) => {
    // 잠깐 끊긴 네트워크 때문이면 다음에 다시 받는다
    loading = null;
    throw e;
  });
  return loading;
}

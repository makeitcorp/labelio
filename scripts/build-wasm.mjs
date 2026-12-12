// labelio-core를 웹용 WASM으로 빌드해 src/platform/wasm/에 놓는다.
// 준비물: rustup target add wasm32-unknown-unknown, 그리고 Cargo.lock과 같은 버전의 wasm-bindgen-cli.
// --install을 붙이면 wasm-bindgen-cli가 없거나 버전이 다를 때 설치한다
import { execFileSync } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import process from "node:process";
import { gzipSync } from "node:zlib";

const root = path.resolve(import.meta.dirname, "..");
const rust = path.join(root, "src-tauri");
const out = path.join(root, "src/platform/wasm");
const TARGET = "wasm32-unknown-unknown";

const run = (command, args) => execFileSync(command, args, { cwd: rust, stdio: "inherit" });
const read = (command, args) =>
  execFileSync(command, args, { cwd: rust, encoding: "utf8", maxBuffer: 1 << 28 });

const metadata = JSON.parse(read("cargo", ["metadata", "--format-version", "1", "--locked"]));
const wanted = metadata.packages.find((p) => p.name === "wasm-bindgen").version;

// 크레이트와 도구의 버전이 다르면 알아보기 어려운 오류로 끝난다
let installed = null;
try {
  installed = read("wasm-bindgen", ["--version"]).trim().split(" ")[1];
} catch {
  // 설치되지 않음
}
const install = ["install", "wasm-bindgen-cli", "--version", wanted, "--locked"];
if (installed !== wanted && process.argv.includes("--install")) {
  run("cargo", install);
} else if (installed !== wanted) {
  console.error(
    `wasm-bindgen ${wanted} 버전이 필요합니다 (지금: ${installed ?? "없음"}).\n` +
      `  cargo ${install.join(" ")}`,
  );
  process.exit(1);
}

run("cargo", ["build", "--locked", "-p", "labelio-wasm", "--target", TARGET, "--profile", "wasm"]);
run("wasm-bindgen", [
  "--target",
  "web",
  "--remove-name-section",
  "--remove-producers-section",
  "--out-dir",
  out,
  path.join(metadata.target_directory, TARGET, "wasm/labelio_wasm.wasm"),
]);

const wasm = path.join(out, "labelio_wasm_bg.wasm");
const kb = (bytes) => `${Math.round(bytes / 1024)}KB`;
console.log(`${wasm}: ${kb(statSync(wasm).size)}, gzip ${kb(gzipSync(readFileSync(wasm)).length)}`);

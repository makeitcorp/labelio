// 웹 빌드(--mode web)에만 붙는 vite 플러그인: 설치 정보와 오프라인용 서비스 워커
import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import type { Plugin } from "vite";

const here = import.meta.dirname;
const { version } = JSON.parse(readFileSync(path.join(here, "../package.json"), "utf8")) as {
  version: string;
};

export function pwa(): Plugin {
  let base = "/";
  let publicDir = "";
  return {
    name: "labelio-pwa",
    apply: "build",
    configResolved: (config) => {
      ({ base, publicDir } = config);
    },
    transformIndexHtml: () => [
      { tag: "link", attrs: { rel: "manifest", href: `${base}manifest.webmanifest` }, injectTo: "head" },
      { tag: "link", attrs: { rel: "icon", href: `${base}icon-192.png` }, injectTo: "head" },
      { tag: "link", attrs: { rel: "apple-touch-icon", href: `${base}icon-192.png` }, injectTo: "head" },
      { tag: "meta", attrs: { name: "theme-color", content: "#ffffff" }, injectTo: "head" },
    ],
    generateBundle: {
      // index.html까지 만들어진 뒤에 목록을 만든다
      order: "post",
      handler(_, bundle) {
        const hash = createHash("sha256");
        const files: string[] = [];
        const add = (name: string, content: string | Uint8Array) => {
          files.push(name);
          hash.update(name).update(content);
        };
        for (const name of Object.keys(bundle).sort()) {
          const item = bundle[name];
          if (!name.endsWith(".map")) add(name, item.type === "chunk" ? item.code : item.source);
        }
        for (const name of readdirSync(publicDir).sort()) {
          if (!name.startsWith(".")) add(name, readFileSync(path.join(publicDir, name)));
        }
        const build = `${version} (${hash.digest("hex").slice(0, 7)})`;
        this.emitFile({
          type: "asset",
          fileName: "sw.js",
          source: readFileSync(path.join(here, "service-worker.js"), "utf8")
            .replace("__VERSION__", build)
            .replace("__FILES__", JSON.stringify(files)),
        });
      },
    },
  };
}

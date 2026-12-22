import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { defineConfig } from "vite";
import type { Plugin } from "vite";
import preact from "@preact/preset-vite";

/**
 * 產生離線用的 sw.js：把這次建置出來的檔案清單寫進去，讓它安裝時整批存起來。
 * 版本號由清單與內容算出，程式有改版本就會變，瀏覽器才知道要換新的。
 */
function serviceWorker(): Plugin {
  return {
    name: "notes-service-worker",
    apply: "build",
    generateBundle(_options, bundle) {
      const built = Object.keys(bundle).filter((name) => name !== "index.html" && !name.endsWith(".map"));
      const files = ["/", ...[...built, ...readdirSync("public")].map((name) => `/${name}`)].sort();
      const template = readFileSync("src/web/sw.js", "utf8");
      const version = createHash("sha256")
        .update(JSON.stringify(files))
        .update(readFileSync("index.html"))
        .update(template)
        .digest("hex")
        .slice(0, 12);
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: template.replace("__VERSION__", version).replace("__PRECACHE__", JSON.stringify(files)),
      });
    },
  };
}

export default defineConfig({
  plugins: [preact(), serviceWorker()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    // `npm run dev:web` 時把 API 與照片轉給 `wrangler dev`
    proxy: { "/api": "http://localhost:8787", "/photos": "http://localhost:8787" },
  },
});

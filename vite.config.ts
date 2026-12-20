import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

export default defineConfig({
  plugins: [preact()],
  build: { outDir: "dist", emptyOutDir: true },
  server: {
    // `npm run dev:web` 時把 API 與照片轉給 `wrangler dev`
    proxy: { "/api": "http://localhost:8787", "/photos": "http://localhost:8787" },
  },
});

import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const here = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  root: here,
  plugins: [react()],
  build: { outDir: path.join(here, "dist"), emptyOutDir: true },
  server: {
    port: 5173,
    fs: { allow: [path.join(here, "..")] },
    proxy: { "/api": "http://127.0.0.1:8000" },
  },
});

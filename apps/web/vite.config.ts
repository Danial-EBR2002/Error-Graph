import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      "@error-graph/shared": fromRoot("../../packages/shared/src/index.ts"),
      "@error-graph/graph-engine": fromRoot("../../packages/graph-engine/src/index.ts"),
      "@error-graph/ai-context": fromRoot("../../packages/ai-context/src/index.ts"),
    },
  },
  server: {
    port: 3000,
  },
  build: {
    outDir: "dist",
    sourcemap: false,
  },
});

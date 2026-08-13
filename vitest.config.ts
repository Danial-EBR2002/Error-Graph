import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const fromRoot = (path: string) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  resolve: {
    alias: {
      "@error-graph/shared": fromRoot("./packages/shared/src/index.ts"),
      "@error-graph/graph-engine": fromRoot("./packages/graph-engine/src/index.ts"),
      "@error-graph/ai-context": fromRoot("./packages/ai-context/src/index.ts"),
    },
  },
  test: {
    include: [
      "packages/**/*.test.ts",
      "apps/**/*.test.ts",
      "apps/**/*.test.tsx",
      "tests/**/*.test.ts",
    ],
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
      exclude: ["**/dist/**", "**/*.d.ts", "**/index.ts"],
    },
  },
});

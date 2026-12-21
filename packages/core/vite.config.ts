import { defineConfig } from "vite-plus";
export default defineConfig({
  test: { pool: "threads", testTimeout: 20000, hookTimeout: 20000 },
  pack: {
    entry: {
      index: "src/index.ts",
      definition: "src/definition.ts",
      server: "src/server.ts",
    },
    dts: { generator: "tsrs" },
  },
});

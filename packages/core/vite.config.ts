import { defineConfig } from "vite-plus";
export default defineConfig({
  // PGlite uses WebAssembly. Isolate its runtime in child processes after V8
  // JIT allocation failures were observed in threaded hosted runs.
  test: { pool: "forks", maxWorkers: 2, testTimeout: 20_000, hookTimeout: 20_000 },
  pack: {
    entry: {
      index: "src/index.ts",
      definition: "src/definition.ts",
      server: "src/server.ts",
    },
    dts: { generator: "tsrs" },
  },
});

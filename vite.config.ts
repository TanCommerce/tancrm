import { defineConfig } from "vite-plus";
export default defineConfig({
  lint: { options: { typeCheck: true, typeAware: true } },
  run: { cache: false },
});

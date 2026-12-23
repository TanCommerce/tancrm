import { randomUUID } from "node:crypto";
import { defineConfig } from "@playwright/test";

process.env.TANCRM_TEST_SESSION ??= randomUUID();
const baseURL = "http://127.0.0.1:4179";
export default defineConfig({
  testDir: "tests/browser",
  workers: 1,
  use: { baseURL, actionTimeout: 5000 },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 850 } } },
    { name: "mobile", use: { viewport: { width: 375, height: 812 } } },
  ],
  webServer: [
    {
      command: "pnpm --dir tests/host exec vp preview --host 127.0.0.1 --port 4179 --strictPort",
      url: baseURL,
      timeout: 45_000,
      reuseExistingServer: false,
    },
    {
      command: "pnpm --dir docs-site exec vp preview --host 127.0.0.1 --port 4180 --strictPort",
      url: "http://127.0.0.1:4180",
      timeout: 45_000,
      reuseExistingServer: false,
    },
  ],
});

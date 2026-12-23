import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";
export default defineConfig({
  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: cloudflare.ignorePatterns,
    options: { typeCheck: true, typeAware: true },
    overrides: [
      // Tests inspect dynamically named exports and absent private fields.
      {
        files: ["tests/**", "packages/*/tests/**"],
        rules: { "quality/no-reflect-get": "off" },
      },
      // These tests inspect whole module exports.
      {
        files: ["tests/**", "packages/*/tests/**"],
        rules: { "import/no-namespace": "off" },
      },
    ],
    // Temporary migration baseline. Each rule is evaluated in a subsequent commit.
    rules: {
      "quality/no-unknown-returns": "off",
      "quality/no-unsafe-dictionary-type": "off",
      "react/set-state-in-effect": "off",
      "typescript/no-non-null-assertion": "off",
      "typescript/no-unsafe-call": "off",
      "typescript/no-unsafe-return": "off",
      "typescript/no-unsafe-type-assertion": "off",
      "unicorn/consistent-function-scoping": "off",
    },
  },
  run: { cache: false },
});

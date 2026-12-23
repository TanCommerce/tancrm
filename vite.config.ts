import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";
export default defineConfig({
  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: cloudflare.ignorePatterns,
    options: { typeCheck: true, typeAware: true },
    // Temporary migration baseline. Each rule is evaluated in a subsequent commit.
    rules: {
      "@nkzw/no-instanceof": "off",
      "import/no-namespace": "off",
      "quality/no-array-filter-map": "off",
      "quality/no-chained-type-assertions": "off",
      "quality/no-conditional-empty-object-spread": "off",
      "quality/no-reflect-get": "off",
      "quality/no-unknown-returns": "off",
      "quality/no-unsafe-dictionary-type": "off",
      "react/button-has-type": "off",
      "react/checked-requires-onchange-or-readonly": "off",
      "react/no-unescaped-entities": "off",
      "react/refs": "off",
      "react/set-state-in-effect": "off",
      "react-hooks/exhaustive-deps": "off",
      "typescript/no-misused-promises": "off",
      "typescript/no-non-null-assertion": "off",
      "typescript/no-unsafe-assignment": "off",
      "typescript/no-unsafe-call": "off",
      "typescript/no-unsafe-return": "off",
      "typescript/no-unsafe-type-assertion": "off",
      "typescript/require-array-sort-compare": "off",
      "typescript/switch-exhaustiveness-check": "off",
      "typescript/use-unknown-in-catch-callback-variable": "off",
      "unicorn/consistent-function-scoping": "off",
      "unicorn/prefer-structured-clone": "off",
    },
  },
  run: { cache: false },
});

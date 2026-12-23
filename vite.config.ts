import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";
export default defineConfig({
  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: cloudflare.ignorePatterns,
    options: { typeCheck: true, typeAware: true },
    overrides: [
      // CMS documents and untrusted payloads use unknown values until validated by their schemas.
      {
        files: [
          "packages/core/src/business-activity.ts",
          "packages/core/src/client-portal.ts",
          "packages/core/src/companies.ts",
          "packages/core/src/contact-address-settings.ts",
          "packages/core/src/contact-attachments.ts",
          "packages/core/src/contact-list-preferences.ts",
          "packages/core/src/contact-merging.ts",
          "packages/core/src/contact-segments.ts",
          "packages/core/src/contact-tags.ts",
          "packages/core/src/contact-timeline.ts",
          "packages/core/src/contacts.ts",
          "packages/core/src/csv-import.ts",
          "packages/core/src/custom-fields.ts",
          "packages/core/src/feature-controls.ts",
          "packages/core/src/incoming.ts",
          "packages/core/src/invoices.ts",
          "packages/core/src/lead-forms.ts",
          "packages/core/src/portal-policy-store.ts",
          "packages/core/src/proposal-drafts.ts",
          "packages/core/src/receipt-ledger.ts",
          "packages/core/src/status-settings.ts",
          "packages/core/src/store-sync.ts",
          "packages/core/src/work-tasks.ts",
          "packages/react/src/donations.tsx",
          "packages/react/src/subscribers.tsx",
          "packages/react/src/work-tasks.tsx",
          "tests/**",
          "packages/*/tests/**",
        ],
        rules: { "quality/no-unsafe-dictionary-type": "off" },
      },
      // CMS and external verifier boundaries intentionally return unknown until schema validation.
      {
        files: [
          "packages/core/src/contact-mail.ts",
          "packages/core/src/crm-api.ts",
          "packages/core/src/incoming-adapter.ts",
          "packages/core/src/incoming.ts",
          "packages/core/src/installation-migrations.ts",
          "packages/core/src/mail-open-observations.ts",
          "packages/core/src/store-sync.ts",
          "packages/core/src/task-reminders.ts",
          "packages/react/src/contact-tags.tsx",
          "tests/**",
          "packages/*/tests/**",
        ],
        rules: { "quality/no-unknown-returns": "off" },
      },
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

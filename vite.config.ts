import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import { defineConfig } from "vite-plus";
export default defineConfig({
  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: cloudflare.ignorePatterns,
    options: { typeCheck: true, typeAware: true },
    overrides: [
      // Test helpers return untyped HTTP fixture results for assertions.
      {
        files: ["tests/**", "packages/*/tests/**"],
        rules: { "typescript/no-unsafe-return": "off" },
      },
      // Test fixtures exercise untyped HTTP responses and mock interfaces.
      {
        files: ["tests/**", "packages/*/tests/**"],
        rules: { "typescript/no-unsafe-call": "off" },
      },
      // Existing assertions describe established index and validated record invariants.
      {
        files: [
          "packages/core/src/contact-attachments.ts",
          "packages/core/src/contact-mail-suppression.ts",
          "packages/core/src/contact-merging.ts",
          "packages/core/src/contact-segments.ts",
          "packages/core/src/contact-timeline.ts",
          "packages/core/src/crm-api.ts",
          "packages/core/src/custom-fields.ts",
          "packages/core/src/lead-form-model.ts",
          "packages/core/src/portal-policy.ts",
          "packages/core/src/private-documents.ts",
          "packages/core/src/proposal-templates.ts",
          "packages/core/src/reports.ts",
          "packages/core/src/status-settings.ts",
          "packages/core/src/store-sync.ts",
          "packages/react/src/custom-fields/settings.tsx",
          "packages/react/src/index.tsx",
          "packages/react/src/pricing-editor.tsx",
          "packages/react/src/status-settings.tsx",
          "tests/**",
          "packages/*/tests/**",
        ],
        rules: { "typescript/no-non-null-assertion": "off" },
      },
      // Clear private state immediately when the identity or request changes before loading new data.
      {
        files: [
          "packages/react/src/companies.tsx",
          "packages/react/src/contact-attachments.tsx",
          "packages/react/src/contact-mail-suppression.tsx",
          "packages/react/src/contact-segments.tsx",
          "packages/react/src/contact-tags.tsx",
          "packages/react/src/contact-timeline.tsx",
          "packages/react/src/csv-import.tsx",
          "packages/react/src/custom-fields/editor.tsx",
          "packages/react/src/custom-fields/settings.tsx",
          "packages/react/src/feature-controls.tsx",
          "packages/react/src/incoming-review.tsx",
          "packages/react/src/invoices.tsx",
          "packages/react/src/lead-forms.tsx",
          "packages/react/src/proposal-drafts.tsx",
          "packages/react/src/status-settings.tsx",
          "packages/react/src/work-tasks.tsx",
        ],
        rules: { "react/set-state-in-effect": "off" },
      },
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
      "typescript/no-unsafe-type-assertion": "off",
      "unicorn/consistent-function-scoping": "off",
    },
  },
  run: { cache: false },
});

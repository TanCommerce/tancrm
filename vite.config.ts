import cloudflare from "@cloudflare/oxlint-config/vite-plus";
import landmines from "@interfere/landmines/configs/recommended.json" with { type: "json" };
import { defineConfig } from "vite-plus";

const landmineRules: Record<string, "error" | ["error", { allow: Record<string, number> }]> =
  Object.fromEntries(Object.keys(landmines.rules).map((rule) => [rule, "error" as const]));

const landmineAllowances = {
  "landmines/no-cold-import-in-test": {
    "packages/core/tests/financial-custom-fields.test.ts": 4,
    "packages/core/tests/proposal-issuance.test.ts": 1,
    "packages/core/tests/private-documents.test.ts": 7,
    "packages/core/tests/custom-field-values.test.ts": 1,
    "packages/core/tests/feature-gating.test.ts": 2,
    "packages/core/tests/client-portal.test.ts": 1,
  },
  "landmines/no-test-doubles": {
    "packages/core/tests/contact-attachments.test.ts": 2,
    "packages/core/tests/installation-migrations.test.ts": 2,
    "packages/core/tests/incoming-replay.test.ts": 1,
    "packages/core/tests/task-reminders.test.ts": 2,
    "packages/core/tests/work-tasks.test.ts": 2,
    "packages/core/tests/contacts.test.ts": 3,
  },
  "landmines/no-conditional-expect": {
    "packages/core/tests/incoming-access-consent.test.ts": 2,
    "packages/core/tests/company-associations.test.ts": 1,
    "packages/core/tests/contact-addresses.test.ts": 8,
    "packages/core/tests/incoming-identity.test.ts": 4,
    "packages/core/tests/contact-aliases.test.ts": 3,
    "packages/core/tests/incoming-review.test.ts": 3,
    "packages/core/tests/incoming-model.test.ts": 11,
    "packages/core/tests/custom-field-values.test.ts": 2,
    "packages/core/tests/company-model.test.ts": 28,
    "packages/core/tests/custom-fields.test.ts": 2,
    "tests/browser/contact-attachments.spec.ts": 1,
    "tests/browser/contact-timeline.spec.ts": 1,
    "tests/browser/feature-controls.spec.ts": 1,
    "packages/core/tests/companies.test.ts": 7,
    "packages/core/tests/contacts.test.ts": 13,
    "tests/browser/contact-mail.spec.ts": 1,
    "tests/browser/lead-forms.spec.ts": 1,
    "tests/browser/work-tasks.spec.ts": 1,
  },
  "landmines/no-cold-start-in-test": {
    "packages/create/tests/create.test.mjs": 3,
    "scripts/workspace-quality.test.mjs": 2,
    "scripts/hosted-candidate.test.mjs": 4,
  },
  "landmines/no-parameter-branch": {
    "packages/core/tests/contacts.test.ts": 1,
  },
  "landmines/no-flake-masking": {
    "packages/core/vite.config.ts": 2,
  },
} satisfies Record<string, Record<string, number>>;

for (const [rule, allow] of Object.entries(landmineAllowances)) {
  landmineRules[rule] = ["error", { allow }] as const;
}

export default defineConfig({
  lint: {
    extends: [cloudflare],
    env: cloudflare.env,
    ignorePatterns: cloudflare.ignorePatterns,
    jsPlugins: landmines.jsPlugins,
    rules: landmineRules,
    options: { typeCheck: true, typeAware: true },
    overrides: [
      // Keep existing helpers beside the workflow or fixture they support.
      {
        files: [
          "packages/core/src/client-portal.ts",
          "packages/core/src/contact-csv.ts",
          "packages/core/src/custom-fields.ts",
          "packages/core/src/index.ts",
          "packages/core/src/proposal-issuance.ts",
          "packages/core/src/store-sync.ts",
          "packages/react/src/receipt-ledger.tsx",
          "scripts/check-outcome-evidence.mjs",
          "scripts/consumer-store.mjs",
          "scripts/consumer-workflows.mjs",
          "scripts/publish-oidc-patch.mjs",
          "scripts/verify-released-archives.mjs",
          "tests/**",
          "packages/*/tests/**",
        ],
        rules: { "unicorn/consistent-function-scoping": "off" },
      },
      // Existing CMS boundaries, DOM selections and test fixtures narrow values validated by their owning schemas.
      {
        files: [
          "packages/core/src/contact-csv.ts",
          "packages/core/src/contact-merging.ts",
          "packages/core/src/custom-fields.ts",
          "packages/core/src/environment-checks.ts",
          "packages/core/src/lead-forms.ts",
          "packages/core/src/status-settings.ts",
          "packages/react/src/companies.tsx",
          "packages/react/src/contact-list-settings.tsx",
          "packages/react/src/contact-mail.tsx",
          "packages/react/src/contact-segments.tsx",
          "packages/react/src/custom-fields/settings.tsx",
          "packages/react/src/donations.tsx",
          "packages/react/src/pricing-editor.tsx",
          "packages/react/src/proposal-templates.tsx",
          "packages/react/src/receipt-ledger.tsx",
          "packages/react/src/status-settings.tsx",
          "packages/react/src/subscribers.tsx",
          "packages/react/src/work-tasks.tsx",
          "tests/**",
          "packages/*/tests/**",
        ],
        rules: { "typescript/no-unsafe-type-assertion": "off" },
      },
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
  },
  run: { cache: false },
});

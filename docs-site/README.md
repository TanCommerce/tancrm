# TanCRM documentation site

The site provides a static, prerendered guide to the CRM plugin, local starter and host integration.

From the repository root, run `pnpm docs:dev` to preview it or `pnpm docs:build` to generate `docs-site/dist`. Run `pnpm --dir docs-site test` and `pnpm --dir docs-site typecheck` for the focused checks.

## Deploy to Cloudflare

Install and authenticate the Cloudflare `cf` CLI version 1.2.0. From the repository root, preview the deployment with `pnpm --dir docs-site run deploy:dry-run`. Run `pnpm --dir docs-site run deploy` to build and publish the static site to the `tancrm-docs` Worker. The deployment uses the account selected in the CLI profile.

The contact screenshot uses synthetic data from the local starter. To refresh it, start the starter, run its `seed:demo` command and capture `/staff/contacts` at 1280 × 800. Review the image for private data before committing it.

## Staff directory example

The site shows this component inside an authenticated CMS staff route. Kiira checks the example with the other repository guides.

```tsx
import { CompanyDirectory } from "@tancrm/react";
import "@tancrm/react/styles.css";

export function CompaniesPage() {
  return <CompanyDirectory />;
}
```

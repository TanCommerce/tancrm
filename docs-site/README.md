# TanCRM documentation site

The site provides a static, prerendered guide to the CRM plugin, local starter and host integration.

From the repository root, run `pnpm docs:dev` to preview it or `pnpm docs:build` to generate `docs-site/dist`. Run `pnpm --dir docs-site test` and `pnpm --dir docs-site typecheck` for the focused checks.

## Deploy to Cloudflare

Install and authenticate the Cloudflare `cf` CLI version 1.2.0 and the GitHub `gh` CLI. From the repository root, preview a local build with `pnpm --dir docs-site run deploy:dry-run`.

Run `pnpm --dir docs-site run deploy` from a clean checkout of current `main` to publish the successful `TanCRM checks` artifact to the `tancrm-docs` Worker. The command verifies the live files against the retained build. The deployment uses the account selected in the local CLI profile. GitHub Actions retains the verified build and does not need Cloudflare credentials.

## Enable unattended deployment

Connect the existing `tancrm-docs` Worker to `TanCommerce/tancrm` in Cloudflare Workers Builds, select `main` as the production branch, and disable preview deployments. Authorize the Cloudflare Workers and Pages GitHub App for the repository, then select a Cloudflare managed build token for the Worker. Cloudflare documents the setup in [Workers Builds](https://developers.cloudflare.com/workers/ci-cd/builds/) and [Build configuration](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

Set the Workers Builds root directory to `docs-site`. Set its build command to:

```sh
node ../scripts/wait-for-main-ci.mjs "$WORKERS_CI_COMMIT_SHA" && corepack pnpm --dir .. exec node scripts/prepare-cms.mjs && corepack pnpm --dir .. install --frozen-lockfile && corepack pnpm --dir .. run docs:build && npm install --prefix "$HOME/.tancrm-build-tools" --no-save --no-package-lock cf@1.2.0
```

Set `NODE_VERSION` to `24` and `SKIP_DEPENDENCY_INSTALL` to `1` under Build variables and secrets. Workers Builds supports the Node override and skip-install flag; the command above performs the frozen workspace install from the repository root. Set its deploy command to:

```sh
"$HOME/.tancrm-build-tools/node_modules/.bin/cf" deploy dist && node ../scripts/smoke-docs-deployment.mjs https://tancrm-docs.gittech.workers.dev/ dist "$WORKERS_CI_COMMIT_SHA"
```

The build waits for successful TanCRM checks for that exact `main` commit. It stops if CI fails or does not finish within 15 minutes. Previews stay off, so pull requests cannot publish to production.

Until the repository connection is enabled, use the local deploy command above.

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

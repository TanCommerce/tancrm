# @tancrm/create

The workspace CLI scaffolds a local TanCRM staff application. This package is private until a separately reviewed npm release.

Build and run it from the repository root.

```sh
pnpm --filter @tancrm/create build
node packages/create/dist/index.mjs ./my-crm
cd my-crm
node scripts/prepare-cms.mjs
pnpm install
pnpm dev
```

The destination must be new or empty. The generated application uses a pinned GitHub CMS build and the released TanCRM packages. Its mock staff authentication is for local development only.

The package is prepared for the `npm create @tancrm@latest my-crm` command after a separately verified public release. Run `pnpm --filter @tancrm/create run smoke` from the repository root to verify the packed CLI and template.

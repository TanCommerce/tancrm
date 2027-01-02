# @tancrm/create

Scaffold a local TanCRM staff workspace from a fresh directory.

```sh
npm create @tancrm@0.1.0 my-crm
cd my-crm
node scripts/prepare-cms.mjs
pnpm install
pnpm dev
```

Use Git, tar, pnpm and Node.js 22.18+, 24.11+ or 26+. The destination must
be new or empty. CMS preparation builds the pinned TanStack CMS revision
from GitHub. The generated project installs both public TanCRM 0.1.3 packages.

Open the loopback URL printed by the server and select Contacts. In a second
terminal, run `pnpm seed:demo` to add synthetic contacts. The starter uses
mock staff authentication for local development. Set up a real host identity
adapter, site grants, and production storage before deployment.

Maintainers can prepare the public archive with
`node packages/create/scripts/pack-release.mjs <output-directory>`.
The published smoke workflow scaffolds from npm, starts the workspace,
renders Contacts and reads back a synthetic contact.

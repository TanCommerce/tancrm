# TanCRM

A CRM plugin for managing private customer records in [TanStack CMS](https://github.com/TanStack/cms). Manage contacts, companies, activity, proposals, invoices and other CRM workflows with host-controlled access. TanCommerce integration is optional.

## Install

TanCRM currently requires a pinned GitHub build of TanStack CMS. Prepare it in your host project before installing the package.

```sh
mkdir -p scripts
curl -fsSL https://raw.githubusercontent.com/TanCommerce/tancrm/1e3c26173a0d882e1b02f35e3f3793b3f797d5b2/scripts/prepare-cms.mjs -o scripts/prepare-tancrm-cms.mjs
node scripts/prepare-tancrm-cms.mjs
```

The script requires Git, tar and pnpm. It builds CMS revision `41e86d5baadbfb75f15354a5ce45a790b9bb54e6` into `.tanstack-cms`. Keep that directory available during installation. Add the matching overrides to your host's `pnpm-workspace.yaml`.

```yaml
overrides:
  "@tanstack/cms-core": file:.tanstack-cms/core
  "@tanstack/cms-api": file:.tanstack-cms/api
  "@tanstack/cms-store-postgres": file:.tanstack-cms/store-postgres
```

```sh
pnpm add tancrm
```

For staff screens, also install [@tancrm/react](https://www.npmjs.com/package/@tancrm/react) and React 19. Add the `@tanstack/cms-ui-react` override pointing to `file:.tanstack-cms/ui-react` if your host uses that CMS package.

## Add TanCRM to your host

Register the definition in your CMS definition.

```ts
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { tancrmDefinition } from "tancrm/definition";

export const definition = defineCmsDefinition({
  collections: [],
  plugins: [tancrmDefinition],
});
```

Register the runtime on the server with your host's authenticated identity and site permission checks.

```ts
import { defineCms } from "@tanstack/cms-core";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { tancrm } from "tancrm";
import { definition } from "./cms.definition";
import { getStaffUser, canAccessContacts, resolveStaffSite } from "./staff.server";

export const cms = defineCms(definition, {
  blockTypes: [],
  storage: createPgliteStorage,
  dataDir: ".data",
  auth: { getUser: getStaffUser },
  plugins: [
    tancrm({
      authorize: ({ userId, action }) => canAccessContacts(userId, action),
      resolveSiteId: ({ userId, request }) => resolveStaffSite(userId, request),
    }),
  ],
});
```

The staff functions are supplied by your host. Mount the CMS HTTP handler and check current permissions on every request. Contact mutations require both read and write grants. PGlite is useful for local development. The write path requires atomic CMS PostgreSQL storage with collection locks.

## Package entries

| Import              | Use                             |
| ------------------- | ------------------------------- |
| `tancrm/definition` | CMS plugin definition           |
| `tancrm`            | Server plugin runtime           |
| `tancrm/server`     | Server-only integration helpers |

See the [host integration guide](https://github.com/TanCommerce/tancrm/blob/main/README.md#integrate-with-a-host) for operations, source verification, consent, optional store synchronization and failure handling. The [release evidence](https://github.com/TanCommerce/tancrm/blob/main/parity/evidence/released-0.1.0.md) describes tested configurations and limits.

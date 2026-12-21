# TanCRM

A native CRM plugin for [TanStack CMS](https://github.com/TanStack/cms). Authorized staff can create, find and update private contacts through the HTTP operations or an optional React directory. It runs without a store. The optional TanCommerce integration is planned.

## Try the local package

Use Git, tar, pnpm and a supported Node version (22.18+, 24.11+ or 26+). Start at the project root.

```sh
node scripts/prepare-cms.mjs
pnpm install --frozen-lockfile
pnpm run ready
```

The preparation step builds the CMS core, HTTP API, React UI and Postgres adapter at [41e86d5](https://github.com/TanStack/cms/tree/41e86d5baadbfb75f15354a5ce45a790b9bb54e6) in an ignored directory. The checks run against disposable PGlite data. The checks build a test host, install the packed plugin in a temporary consumer and read back a saved lead after reopening the store. A separate step adds the packed React screen and verifies its rendering and stylesheet. Setup and consumer installation can access the network.

To run just the HTTP workflow tests, use `pnpm --filter tancrm run test`. The [test fixture](packages/core/tests/contacts.test.ts) supplies synthetic staff identities for that process only. The [consumer](scripts/consumer.mjs) is also a test fixture. Keep test identities out of real hosts.

## Integrate with a host

Use the local package and the same pinned CMS build across your host and plugin. There is no public release. Add the definition to the host's existing collection and plugin configuration.

```ts
// cms.definition.ts
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { tancrmDefinition } from "tancrm/definition";

export const definition = defineCmsDefinition({
  collections: [],
  plugins: [tancrmDefinition],
});
```

Register the runtime on the server. The host provides authenticated staff identities and checks site permissions on each request. Return true only for actions currently granted to that staff member. The example assumes your own server-side identity and grant functions.

```ts
// cms.config.ts
import { defineCms } from "@tanstack/cms-core";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { tancrm } from "tancrm";
import { definition } from "./cms.definition";
import { getStaffUser, canAccessContacts } from "./staff.server";

export const cms = defineCms(definition, {
  blockTypes: [],
  storage: createPgliteStorage,
  dataDir: ".data",
  auth: { getUser: getStaffUser },
  plugins: [tancrm({ authorize: ({ userId, action }) => canAccessContacts(userId, action) })],
});
```

Mount the host's CMS HTTP handler. Send JSON by POST with a valid staff session and trusted origin to `/api/cms/v1/ops/<operation>`. Use the response's `result` field. The update operation accepts the full contact returned by create or get, including its current revision.

| Operation              | Example body                                                                                             | Result                                     |
| ---------------------- | -------------------------------------------------------------------------------------------------------- | ------------------------------------------ |
| `tancrmContactAccess`  | `{}`                                                                                                     | Whether this reader can write (`canWrite`) |
| `tancrmCreateContact`  | `{"name":"Sam Example","email":"sam@example.test"}`                                                      | New lead with ID and revision              |
| `tancrmGetContact`     | `{"id":"<saved UUID>"}`                                                                                  | Current private contact                    |
| `tancrmSearchContacts` | `{"query":"Sam","status":"lead","offset":0,"limit":25}`                                                  | Matching items and hasMore                 |
| `tancrmUpdateContact`  | `{"id":"<saved UUID>","revision":1,"name":"Sam Example","email":"sam@example.test","status":"customer"}` | Updated contact and new revision           |

Search applies literal case-insensitive matching to name and email before paging by ID. The default limit is 25, maximum 100. An email collision or stale edit returns 409. For `error.details.reason` equal to `EMAIL_IN_USE`, correct the address. For `STALE_REVISION`, reload the current record and reconcile before retrying. Treat other conflicts conservatively and check the result of an uncertain save before resubmitting. A manual create never silently merges records.

## Add the optional staff directory

The private `@tancrm/react` workspace package uses React 19. Keep the existing site routes, session provider, CMS admin shell and same-origin HTTP handler. Add the [Contacts navigation and route definition](tests/host/src/definition.ts) to the host’s plugins alongside `tancrmDefinition`. The [example host](tests/host/vite.config.ts) owns its homepage and mounts the CMS under `/staff`. Set the route path to match your own admin prefix.

```tsx
import { ContactDirectory } from "@tancrm/react";
import "@tancrm/react/styles.css";
import { useCmsAuth } from "@tanstack/cms-ui-react";
import { AdminShell } from "@tanstack/cms-ui-react/primitives";

export function ContactsRoute() {
  const session = useCmsAuth();
  return (
    <AdminShell>
      <ContactDirectory key={session.user?.id} />
    </AdminShell>
  );
}
```

Use [private, no-store route headers](tests/host/src/routes/contacts.tsx). Reset the route on sign-out or identity or site changes. Allow the [host navigation to wrap](tests/host/src/routes/staff.css) on narrow screens. Keep any recording, analytics, persistent query caches and service worker caches away from staff data. The directory keeps filters, results and drafts in memory. It clears them after a denied request. The server checks grants on each request.

Search by name or email, choose Lead or Customer and move between pages of 25 contacts. A stale edit leaves the draft visible until staff reload the current version. If a save response is lost, check the directory before entering the details again.

### Run the browser checks

After the local setup above, use the bundled test host with Chromium.

```sh
pnpm exec playwright install --only-shell chromium
pnpm run test:browser
```

The runner starts the built TanStack Start fixture on `127.0.0.1:4179`. It uses disposable PGlite data, test cookies and synthetic users to check the original article, Content route and contact workflows at desktop and 375 CSS pixels. Keep this test server local. Its identity fixture is unsuitable for production.

## Contact permissions

Use one isolated store per site. The CMS must include contacts in the staff session’s scope. Every operation requires `content.read`. Saving also requires `content.write`, including for custom CMS roles. TanCRM also checks the host grants below.

| Current site grants    | Get and search | Create and update |
| ---------------------- | -------------- | ----------------- |
| Neither or write alone | Denied         | Denied            |
| Read alone             | Allowed        | Denied            |
| Read and write         | Allowed        | Allowed           |

Use `tancrmContactAccess` to show edit controls only when `canWrite` is true. It requires the same access as search. Every save rechecks current permissions and grants.

A read grant covers all contacts on that site. Both writes return the saved record, so they require both grants. Missing grants produce the same denial for new and existing contacts before checking for duplicates or revision conflicts.

## Changing an email

After an update commits a different normalized address, another person can immediately claim the previous one. The original contact keeps its ID and history. A change in case or outer whitespace, a rejected save or a rollback leaves the address reserved. Trashed contacts also retain their address. Keep external identity, portal permissions and marketing consent separate from email ownership.

## Boundaries

- Use trusted host staff authentication. Demo mode, anonymous requests, agent sessions and API keys cannot substitute for a granted staff user. Keep client identity separate.
- Records stay unpublished. Generic content access is closed. The host must protect database access, backups, server extensions, request logs and event handlers. Explicit create or update webhooks that can receive contacts block writes until scoped to other collections.
- The write path requires an atomic, writable CMS PostgreSQL adapter with collection locks. Local proof covers PGlite. Multi-process PostgreSQL, hosted deployments and production identity providers remain unverified.
- The first workflow requires a name and primary email. It supports lead and customer. Additional lifecycle states, aliases, companies, tasks, forms, client access, quotes, invoicing, imports and store synchronization are future work.

## Parity tracking

[Jetpack CRM](https://wordpress.org/plugins/zero-bs-crm/) 6.8.7 is the behavioral reference. The comparison covers core workflows and bundled modules, with [commercial extensions](https://jetpackcrm.com/extensions/) tracked separately. See [the resume guide](RESUME.md) for local Spec Kit paths and the [constitution](.specify/memory/constitution.md) for project principles. The specification files are local and ignored by Git.

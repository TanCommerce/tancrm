# TanCRM

A native CRM plugin for [TanStack CMS](https://github.com/TanStack/cms). Authorized staff can create, find and update private people and company records, and explicitly link people to companies. Contact and company screens are available as optional React components. The optional TanCommerce integration remains separate. Visit the [documentation site](https://tancrm-docs.gittech.workers.dev/).

## Documentation and local starter

After preparing the CMS and installing dependencies, run the documentation site with `pnpm docs:dev`. Build it with `pnpm docs:build` for a static site in `docs-site/dist`.

Run `pnpm run build` and `pnpm starter:dev` for the local staff workspace. Add synthetic contacts with `pnpm --filter @tancrm/starter seed:demo` in another terminal. The starter uses development-only mock authentication. Production requires a real identity adapter, site grants and production storage.

To create a standalone project, run `npm create @tancrm@0.1.0 my-crm`. Follow the [creator instructions](packages/create/README.md) to prepare the pinned CMS, install dependencies, and start the local staff workspace.

## Try the local package

Use Git, tar, pnpm and a supported Node version (22.18+, 24.11+ or 26+). Start at the project root.

```sh
node scripts/prepare-cms.mjs
pnpm install --frozen-lockfile
pnpm run ready
```

The preparation step builds the CMS core, HTTP API, React UI and Postgres adapter at [41e86d5](https://github.com/TanStack/cms/tree/41e86d5baadbfb75f15354a5ce45a790b9bb54e6) in an ignored directory. The checks run against disposable PGlite data. The checks build a test host, install the packed plugin in a temporary consumer and read back a saved lead after reopening the store. A separate step adds the packed React screen and verifies its rendering and stylesheet. Setup and consumer installation can access the network.

The workspace links CMS core from the prepared directory so pnpm can check its actual package version against TanCRM’s peer. The root supplies the linked core package’s runtime dependencies. After installation, run `pnpm peers check` to check the starter and test host.

To run just the HTTP workflow tests, use `pnpm --filter tancrm run test`. The [test fixture](packages/core/tests/contacts.test.ts) supplies synthetic staff identities for that process only. The [consumer](scripts/consumer.mjs) is also a test fixture. Keep test identities out of real hosts.

## Workspace quality checks

`pnpm run ready` builds both packages and the host, checks formatting and types, runs tests and hygiene checks, and verifies packed consumers. `pnpm run test:docs` checks relative links and heading anchors in the tracked guides and parity records. After building, `pnpm run test:dts` checks the published declaration imports for both packages. Run `pnpm run test:quality-scripts` to verify that these checks reject broken fixtures.

## Install the public packages

The npm packages require the pinned TanStack CMS build until a compatible CMS version is published to npm. Copy the [CMS preparation script](scripts/prepare-cms.mjs) into the host as `scripts/prepare-tancrm-cms.mjs` and run `node scripts/prepare-tancrm-cms.mjs` to build revision `41e86d5baadbfb75f15354a5ce45a790b9bb54e6` in your host root. The script requires Git, tar and pnpm. It builds from the upstream GitHub repository and writes the packages to `.tanstack-cms`.

Package the prepared CMS builds as local archives in the host root. Repeat this step after preparing or updating the pinned CMS build.

```sh
mkdir -p .tanstack-cms/archives
for name in core api store-postgres ui-react; do
  tar -czf ".tanstack-cms/archives/$name.tgz" -C .tanstack-cms "$name"
done
```

Add these overrides to the host's `pnpm-workspace.yaml` before installing. Keep the archives available in each installation environment.

```yaml
overrides:
  "@tanstack/cms-core": file:.tanstack-cms/archives/core.tgz
  "@tanstack/cms-api": file:.tanstack-cms/archives/api.tgz
  "@tanstack/cms-store-postgres": file:.tanstack-cms/archives/store-postgres.tgz
  "@tanstack/cms-ui-react": file:.tanstack-cms/archives/ui-react.tgz
```

```sh
pnpm add @tanstack/cms-core@file:.tanstack-cms/archives/core.tgz tancrm@0.1.2 @tancrm/react@0.1.2
pnpm peers check
```

Install `@tancrm/react` only if you use the staff screen. The overrides require the archives to exist in each installation environment. See the [release evidence](parity/review-and-release.md) for verified configurations.

## Integrate with a host

Use the same pinned CMS build across your host and plugin. Add the definition to the host's existing collection and plugin configuration.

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
import { getStaffUser, canAccessContacts, resolveStaffSite } from "./staff.server";
import { findConfiguredSourceState, verifyTrustedExternalSubject } from "./sources.server";

export const cms = defineCms(definition, {
  blockTypes: [],
  storage: createPgliteStorage,
  dataDir: ".data",
  auth: { getUser: getStaffUser },
  plugins: [
    tancrm({
      authorize: ({ userId, action }) => canAccessContacts(userId, action),
      resolveSiteId: ({ userId, request }) => resolveStaffSite(userId, request),
      resolveSourceState: (scope) => findConfiguredSourceState(scope),
      verifyIdentityProof: (request, scope) => verifyTrustedExternalSubject(request, scope),
    }),
  ],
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

## Receive activity from a configured source

The server-only `tancrm/server` entry exports `createIncomingSourceAdapter`. A host owns the source endpoint and configures one adapter per source connection. Its verifier receives the original `Request`, checks source authentication, resolves the site and returns only a normalized item. Do not put source credentials in CMS documents, contact fields or browser code.

```ts
import { createIncomingSourceAdapter } from "tancrm/server";
import { verifyYourFormRequest, isConfiguredAndActive } from "./forms.server";

const formAdapter = createIncomingSourceAdapter({
  sourceId: "forms",
  instanceId: "website-forms",
  verifyRequest: async (request) => {
    const verified = await verifyYourFormRequest(request);
    return {
      siteId: verified.siteId,
      itemKey: verified.immutableSubmissionId,
      subject: verified.stablePersonId,
      email: verified.email,
      activityKind: "enquiry",
      summary: verified.safeSummary,
      occurredAt: verified.occurredAt,
    };
  },
  getSourceState: ({ siteId, sourceId, instanceId }) =>
    isConfiguredAndActive(siteId, sourceId, instanceId) ? "active" : "revoked",
});
```

The adapter checks source state again inside the atomic write transaction. It rejects invalid or unknown fields and requires an immutable `itemKey` and stable `subject`. `itemKey` and `subject` are each limited to 255 UTF-8 bytes. `additionalSubjects` accepts at most four distinct values. `summary` is limited to 4,096 UTF-8 bytes, email to 254 bytes, and timestamps must be ISO-8601. Activity kinds are `enquiry`, `import-row` and `store-event`. The configured source ID is 1–64 characters matching a lowercase identifier. The instance ID is limited to 128 UTF-8 bytes.

TanCRM uses `(siteId, sourceId, instanceId, itemKey)` as the replay key. An identical replay returns the stored disposition. Reusing the full key with changed contents returns a conflict without another activity. A current verified binding to one active contact can create one activity. Email alone, a revoked or ambiguous binding, conflicting identity evidence, or an email now owned by another contact creates a private pending item instead. No match changes a contact, staff or portal access, or marketing consent.

Staff list and inspect operations require current CMS `content.read` and CRM read grants. Linking or dismissing an item also requires current CMS `content.write` and CRM write grants. The `tancrm` runtime needs host callbacks for current site resolution and source state. Identity binding creation additionally needs a host proof verifier that derives proof from the current server request. Binding inputs do not accept a caller-supplied subject, contact owner claim or verification flag.

| Operation                                                           | Purpose                                                             |
| ------------------------------------------------------------------- | ------------------------------------------------------------------- |
| `tancrmListIncoming`                                                | List pending items for the resolved site                            |
| `tancrmGetIncoming`                                                 | Inspect one site-scoped incoming item                               |
| `tancrmResolveIncoming`                                             | Explicitly link or dismiss a pending item                           |
| `tancrmCreateIdentityLink`                                          | Create a link after the host independently verifies source identity |
| `tancrmRevokeIdentityLink`                                          | Revoke an existing source identity link                             |
| `tancrmListPortalGrants`                                            | Inspect access grants attached to a contact                         |
| `tancrmCreatePortalGrant` / `tancrmRevokePortalGrant`               | Add or revoke a host-resolved principal grant                       |
| `tancrmListMarketingConsentEvents` / `tancrmRecordMarketingConsent` | Inspect and append consent evidence                                 |

These native workflows are covered by synthetic form, import-row and store-event fixtures. They do not establish direct compatibility with WooCommerce, Jetpack Forms, MailPoet, GiveWP or any other service. The staff review API has no queue UI yet.

## Record portal grants and marketing consent

Portal grants and consent events are private records attached to a contact ID. Email changes never move or copy them. TanCRM does not authenticate portal users or send campaigns. Staff inspection requires both CMS and CRM read grants. Staff mutations require both read and write grants. Configure `resolvePortalPrincipalId` to resolve an authorized staff selection to a stable host principal ID; do not return an email or credential.

```ts
import { tancrm } from "tancrm";
import { canAccessContacts, resolveStaffSite, resolveActivePortalPrincipal } from "./staff.server";

tancrm({
  authorize: ({ userId, action }) => canAccessContacts(userId, action),
  resolveSiteId: ({ userId, request }) => resolveStaffSite(userId, request),
  resolvePortalPrincipalId: ({ siteId, contactId, principalRef }) =>
    resolveActivePortalPrincipal(siteId, contactId, principalRef),
});
```

A consent event must include its purpose, channel, decision, decision time and bounded opaque evidence reference. Replaying an unchanged event returns the saved event; changing a payload under the same key conflicts.

For source-recorded consent, use the server-only `recordVerifiedMarketingConsent` helper with a configured source verifier. The verifier must authenticate the original request and return a stable source subject, event key, purpose, channel, decision time and opaque evidence reference. TanCRM resolves the contact only through that source's active verified identity link, checks source state again in the write transaction and denies an unlinked, ambiguous or revoked subject. Do not accept a browser-supplied contact ID or use email as proof.

```ts
import { recordVerifiedMarketingConsent } from "tancrm/server";
import { verifyFormConsent, isConfiguredAndActive } from "./forms.server";

export async function recordConsent(request: Request, siteId: string) {
  return recordVerifiedMarketingConsent(
    request,
    { siteId, sourceId: "forms", instanceId: "website-forms" },
    (originalRequest, scope) => verifyFormConsent(originalRequest, scope),
    (scope) => (isConfiguredAndActive(scope) ? "active" : "revoked"),
  );
}
```

## Add the optional staff screens

The private `@tancrm/react` workspace package uses React 19. Keep the existing site routes, session provider, CMS admin shell and same-origin HTTP handler. Add the Contacts and Companies navigation and route definitions from [the example host](tests/host/src/definition.ts) to your host alongside `tancrmDefinition`. The [example host](tests/host/vite.config.ts) mounts staff screens under `/staff`. Set the route paths to match your own admin prefix.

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

Use [private, no-store route headers](tests/host/src/routes/contacts.tsx). Reset the route on sign-out or identity or site changes. Allow the [host navigation to wrap](tests/host/src/routes/staff.css) on narrow screens. Keep any recording, analytics, persistent query caches and service worker caches away from staff data. The screens keep filters, results and drafts in memory and clear them after a denied request. The server checks grants on each request.

Search by name or email, choose Lead or Customer and move between pages of 25 contacts. A stale edit leaves the draft visible until staff reload the current version. If a save response is lost, check the directory before entering the details again.

### Run the browser checks

After the local setup above, use the bundled test host with Chromium.

```sh
pnpm exec playwright install --only-shell chromium
pnpm run test:browser
```

The runner starts the built TanStack Start fixture on `127.0.0.1:4179`. It uses disposable PGlite data, test cookies and synthetic users to check the original article, Content route, contacts and company workflows at desktop and 375 CSS pixels. Keep this test server local. Its identity fixture is unsuitable for production.

## Company records and relationships

Company profiles are private, site-scoped records with lead/customer status, primary and secondary address fields, phone values and social identifiers. Company search matches name and business email literally and pages in stable ID order. Profile updates require the current revision; partial updates preserve omitted fields.

| Operation                                                                                 | Purpose                                                                   |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `tancrmCompanyAccess`                                                                     | Check company read access and whether the current staff member can write. |
| `tancrmCreateCompany`, `tancrmGetCompany`, `tancrmSearchCompanies`, `tancrmUpdateCompany` | Create, read, search and revision-update a company.                       |
| `tancrmAssociateCompany`, `tancrmUnlinkCompany`                                           | Explicitly add or remove one person/company link by stable IDs.           |
| `tancrmCompanyContacts`, `tancrmContactCompanies`                                         | Read stable pages of minimal linked-person or linked-company projections. |
| `tancrmRemoveCompany`                                                                     | Tombstone one company and close its active links in the same transaction. |

Linking never matches on name or email. Repeating an active pair returns the existing link; re-adding an unlinked pair creates a new attributed history record. Removing a company preserves people and their links to other companies. Portal grants and marketing consent are not granted by a company relationship.

The company directory is available at `/staff/companies` in the example host. The contact detail embeds its company links; company detail lists associated people. Cancel and confirm are keyboard operable, confirmation returns focus, removal keeps the directory filter, and denied relationship reads clear the private contact view.

Company reads need current CMS `content.read` and CRM read grants. Company profile writes need both read grants and both write grants. Relationship operations also require the staff session to include the contact, company and association collections; company-only scoped sessions cannot resolve person links. Mutations require writable atomic CMS Postgres storage and collection locks. PGlite and PostgreSQL 17 host tests cover this boundary, including hosted CI. Production deployments and multi-process configurations remain unverified.

The company operations and screen are native TanCRM workflows. They do not demonstrate direct Jetpack CRM, WooCommerce or other service compatibility. The outcomes index records the company profile, relationship and removal work as partial until each bundled baseline obligation has full local, packed, host, hosted and release evidence plus independent review.

## Custom field settings

Mount the optional `CustomFieldSettings` screen from `@tancrm/react` in a private staff route, following [the example](tests/host/src/routes/custom-fields.tsx). The settings operations `tancrmGetCustomFieldSettings` and `tancrmUpdateCustomFieldSettings` manage one site and object family per request. Reads require current CMS and CRM read grants. Updates require both read and write grants and the current settings revision.

Definitions support contact, company, address, quote, invoice and transaction families. Keys remain reserved after retirement. Labels, visibility and order can change independently. Choice options and auto-number settings are validated on the server. Existing auto-number counters cannot decrease or be reset by changing the field type. Settings and values use private system collections.

Values can be stored for contacts, companies, addresses, quotes, invoices and transactions. The [outcome register](parity/outcomes.md) tracks C08 evidence and its scoped independent decision.

### Custom field values

Contact and company create and update operations accept an optional `customFields` array. Each entry contains the stable `key`, the observed value `revision` (0 for a new value), and a typed `value`. Address entries also include `addressSlot` with `primary` or `secondary`. Send `null` to clear a non-number value while preserving its revision. Omit `value` for a new auto-number field. The server assigns the number and commits the record and values together.

`tancrmGetCustomFieldValues` reads a record’s private values. `tancrmUpdateCustomFieldValues` also requires the current owner revision. Both operations require a trusted site resolver and current staff grants. Hidden and retired values remain private and are omitted from staff views.

New contacts created with a site resolver are bound to that site. Before using custom fields on older unbound contacts, a trusted host may call `bindLegacyContactToSite` from `tancrm/server` with the verified site, contact ID, current revision and actor. The host must establish ownership for each selected record. Binding cannot move an already bound contact.

### Installation upgrade

For installations with multiple legacy contacts, a trusted server operator can use `previewInstallationMigration`, `applyInstallationMigration` and `restoreInstallationMigration` from `tancrm/server`. Supply one verified `{ id, siteId, revision }` binding for every live unbound contact. Preview returns a fingerprint. Apply requires the same bindings, fingerprint and an attributable actor. The upgrade requires writable atomic Postgres storage and collection locks. Replays are safe. Existing site-bound contacts stay unchanged.

Restore requires the fingerprint and actor. It stops if any affected contact has changed and creates new revisions on success. The private journal contains contact snapshots. Restrict operator access and protect backups. Do not expose these server operations to untrusted callers. A restore returns affected contacts to their previous unbound state, so review access controls before reopening the installation.

### Contact tags

The staff contact detail provides a site-scoped tag vocabulary and membership editor. Shared labels are unique within a site, including archived labels. Renaming preserves tag IDs. Archiving hides a tag from active memberships and prevents new assignments. Contact merges retain source memberships for audit and copy active tags to the primary contact. Changes require current read and write grants. Segmentation remains a separate workflow.

### Contact timeline

Staff can read a contact’s chronological timeline of internal notes and linked incoming activity. Notes require current read and write grants and use an idempotency key for safe retries. Merged contact history retains its original attribution. Internal notes are private and excluded from public content exports. Company timelines and client-visible activity remain separate work.

### Protected contact attachments

Staff can upload PDF, PNG, JPEG and UTF-8 text files up to 2 MiB. Files are stored in private CRM collections and downloaded through a current staff grant. The application checks file signatures and names and forces downloads. Files retain their original contact attribution after a merge.

Signature checks do not provide malware scanning. Hosts that require scanning should enforce it before accepting uploads. Configure the CMS JSON request limit to accommodate the base64-encoded file and request metadata. Protect raw CMS backups because they contain private file content.

### Contact segments

Staff can preview and save dynamic contact segments using all or any conditions. Supported fields include name, email, status, tags, creation and last contact. Dates use ISO instants with explicit offsets. Ranges include the start and exclude the end. Missing dates have separate conditions. Last contact currently uses linked enquiries and their merged history. Archived tag references require review before a segment can run.

Use `exportPublicCmsContent` from `tancrm/server` for an explicit allowlist of non-system host collections. The CMS’s raw server-side export and backup APIs include private collections and require privileged storage access. Keep those APIs and backup files restricted to trusted operators.

## Contact permissions

Use one isolated store per site. The CMS must include contacts in the staff session’s scope. Every operation requires `content.read`. Saving also requires `content.write`, including for custom CMS roles. TanCRM also checks the host grants below. Source-recorded consent additionally requires an active configured source and an active verified identity link.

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
- The write path requires an atomic, writable CMS PostgreSQL adapter with collection locks. Tests cover PGlite and PostgreSQL 17 in local and hosted CI environments. Production deployments, multi-process configurations and production identity providers remain unverified.
- Contact records require a name. Email requirements and available statuses are configurable. The [outcome register](parity/outcomes.md) tracks the implemented workflows and remaining verification and release gates.

## Parity tracking

[Jetpack CRM](https://wordpress.org/plugins/zero-bs-crm/) 6.8.7 is the behavioral reference. The comparison covers core workflows and bundled modules, with [commercial extensions](https://jetpackcrm.com/extensions/) tracked separately. See [the resume guide](RESUME.md) for local Spec Kit paths and the [constitution](.specify/memory/constitution.md) for project principles. The Spec Kit working files are local and ignored by Git. The [versioned baseline and public outcome register](parity/README.md) preserve the approved comparison scope and evidence limits.

## Contact email aliases

The contact editor accepts one alternate email per line. Create and update operations also accept an optional `aliases` array. Omitting it preserves the current set and an empty array removes it. Primary and alternate addresses must be unique across contacts. Staff search includes aliases. Incoming email matches remain pending unless a verified source identity establishes the contact.

## Contact deletion

Authorized staff can delete a site-bound contact at its current revision. The operation removes the contact from the directory, revokes linked identity and portal grants, and closes active company associations. Private activity and consent history remain attached to the original ID. The former primary email becomes available after the transaction commits. This operational deletion does not fulfill a privacy erasure request. Hosts need a separate retention and erasure policy.

## Environment checks

Open Contacts and choose **Environment checks**, or POST an empty object to `tancrmCheckEnvironment`. Current CMS and CRM read grants are required. The checks report authentication, site resolution, writable atomic Postgres capabilities and private webhook configuration using fixed messages. They do not read customer records, call providers or verify a deployment. Exclude CRM collections from CMS webhooks before enabling them.

## Email-free contacts

Set `allowEmailFreeContacts: true` on the trusted host configuration with `resolveSiteId` to allow named contacts without a primary email. The default requires an email. Existing email-free contacts remain editable when the option is disabled. Blank addresses never participate in identity matching, and nonblank addresses and aliases remain unique.

## Contact ownership

Configure `resolveContactOwnerId` alongside `resolveSiteId` to enable staff assignment. The host must resolve the supplied reference to a stable active staff ID and verify that the current actor may assign that staff member at the site. Return undefined for an ineligible target. The operation requires current read and write grants and the contact revision. Passing a null reference clears ownership. Assignment provides no additional access or marketing consent.

## Contact merging

Open a primary contact and choose **Merge contact** to find a duplicate and review the proposed changes. Confirmation checks both revisions and the preview state. The primary keeps existing values and receives eligible blank-field fills. Company links are consolidated. Source identity links and portal grants are revoked, and consent and activity remain attributed to the source. A private receipt preserves the source snapshot and relationship provenance. After an interrupted confirmation, check the receipt before retrying.

## Contact list preferences

With a trusted site resolver, staff can save their own contact directory columns and sort order. Name remains visible. The allowed fields are name, primary email and status. Sorting occurs before pagination, with stable storage ordering for ties. Preference writes require both staff grants and the current revision.

## Contact status and directory defaults

Authorized staff can configure site status labels, active states, the default for new contacts and directory display defaults. Status keys remain stable. Retired statuses stay readable and searchable on existing contacts. Staff with saved list preferences keep their own settings when site defaults change. Settings updates require the current revision and both staff grants.

## Bundled feature controls

With a trusted site resolver, staff can open **Feature controls** in the contact directory. The screen lists the fourteen comparison keys, their availability and the controls for installed features. Changes require current read and write grants and the observed settings revision. The controls gate the corresponding native workflows. Disabling a feature retains its records for reactivation. Host integrations require their own verified configuration.

### Private work tasks

Staff can schedule, assign, edit and complete work on a contact or enabled company from its detail screen. The list uses the browser's local day, including daylight saving transitions. Stored schedules retain their instants and time zone. Tasks remain private and keep their original target after a contact merge.

Hosts may provide `resolveTaskAssigneeId` to resolve an authorized active staff reference for the current site and target. Assignment is denied when the resolver is absent or rejects the reference. Creation retries use the same task key, and edits and completion require the current revision. Due reminders are tracked separately.

### Task reminder processing

Staff can schedule one reminder for an assigned task revision. Editing or completing the task invalidates an unsent reminder. A trusted host scheduler calls `processDueTaskReminders` from `tancrm/server` with a site ID and a `TaskReminderProvider`. The host must implement durable idempotency, authoritative lookup and current recipient authorization. Provider callbacks must honor the abort signal and must not reenter CRM storage while processing holds its locks. Hosts should run the job regularly and monitor uncertain and failed results.

An accepted receipt is distinct from delivery. Hosts may call `reconcileTaskReminderDelivery` when their provider supports authoritative delivery lookup. Without a configured provider and scheduler, reminders remain pending. The bundled tests use a simulated provider.

### Native lead forms

Staff can configure and enable a lead form from the contact directory. The form ID identifies its private configuration. Mount `handleLeadFormRequest` from `tancrm/server` on a host-owned route and pass the trusted site ID, form ID, allowed origin and a durable rate limiter using trusted client identity. The handler supports GET and POST. Embed the same-origin route with `<LeadForm endpoint="/api/lead-forms/FORM_ID" />` from `@tancrm/react`.

Submissions enter the private incoming review queue. Staff must independently confirm a contact before linking. Disabling a form prevents new submissions and retains earlier enquiries for review. Public submissions never grant portal access or marketing consent. Direct Jetpack Forms compatibility requires separate verification.

### Contact mail preferences

Staff can record an evidence-backed do-not-email preference on a contact. Changes are private and attributed. Changing or reusing an email address leaves the preference with the original contact. Merged contacts retain suppression until staff explicitly review the inherited decisions. Clearing suppression grants no marketing consent or portal access.

The trusted server export `getContactMailSuppression` returns the effective preference for a site and contact. Mail processors must check it together with current purpose-specific consent before sending. This preference alone does not authorize a send.

### Contact mail

Hosts configure `resolveContactMailTransport` to return a stable transport ID for an authorized site, staff sender, message kind and purpose. Restrict transactional purposes to genuine operational messages. Staff queue plain-text messages to the current primary address. A missing transport prevents scheduling.

A trusted host job calls `processContactMail` from `tancrm/server` with the matching site and transport ID, a `ContactMailProvider`, and an `authorizeSender` callback that checks current staff grants and permitted message kinds and purposes. The processor rechecks the contact revision, suppression and purpose-specific marketing consent before sending. A changed contact requires a new message.

The provider must durably deduplicate effect keys, support authoritative lookup and honor abort signals. An unknown result remains uncertain until lookup can resolve it. Definitive retryable rejections stop after five attempts. Use `reconcileContactMailDelivery` for providers that can confirm delivery. Acceptance alone does not prove delivery. Provider callbacks must not reenter CRM storage while the processor holds its locks.

### Event mail templates

Staff can preview and edit private, versioned plain-text templates from the contact directory. Each event exposes its permitted placeholders. Contact messages may use the current contact template when queued. The server renders the selected contact's name and message content and retains the rendered snapshot and template revision with the queued effect.

Quote, invoice, statement, task and portal templates have separate placeholder sets. Their business producers require their own authorization and integration checks. Template previews use example data.

### Optional mail open observations

A trusted host may call `recordVerifiedContactMailOpen` from `tancrm/server` after connecting a provider. Supply the site and transport scope, a current connection authorization check and a verifier that authenticates the original request and returns the receipt, event key, observation time and opaque evidence reference. The host must verify provider signatures and bound request bodies.

Observations are private and deduplicated. They do not establish a human read or delivery. TanCRM does not install tracking pixels or collect IP addresses.

## Reconcile verified store settlements

A configured store adapter may include cumulative `settlements` in a verified order event or page. Only supply this field when the host verifier has independently established the provider's confirmed payment and refund evidence. A completed order status alone never creates a receipt. The host must enable invoice generation and the Transactions feature. Events with settlements and no available invoice remain pending.

Each capture supplies an opaque `externalId`, `amountMinor`, `feeMinor`, `taxMinor`, `discountMinor`, an ISO `occurredAt` and a `refunds` array. Each refund supplies its own `externalId`, `amountMinor`, `feeReturnedMinor`, `taxReversedMinor`, `discountReversedMinor` and `occurredAt`. Amounts use the order currency's minor units. The refund amounts must sum to `refundedMinor`. Captures cannot exceed the order total. Previously recorded evidence must remain present and unchanged in later events. New captures and refunds are applied once, in the same transaction as the order and invoice. Changed or missing evidence is held for review. Store lifecycle changes retain ledger history.

The host owns provider verification and must supply stable references scoped to the connection. This path supports confirmed captures and refunds with complete breakdowns. Chargebacks, overpayments and provider-specific settlement reconciliation require separate host handling.

## CSV source identities

CSV imports use a stable row key for replay. When a source has a separate person identifier, set `subjectHeader` on `ImportCsvBatch` to its column name. Optionally supply up to four `additionalSubjectHeaders` for other identity evidence. The staff import form exposes the same fields. Each header must be distinct from the row key and mapped contact fields. Empty additional values are ignored.

The registered source and its identity columns require staff verification. Additional identity evidence holds the row for review. Existing conflicting or revoked bindings prevent ordinary CSV review from linking the row. Imports never overwrite existing contact profiles. Company associations remain a separate authorized staff action.

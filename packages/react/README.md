# @tancrm/react

Optional React 19 staff screens for [TanCRM](https://www.npmjs.com/package/tancrm) on TanStack CMS. Includes contact and company directories and components for additional CRM workflows.

## Install

First prepare the pinned GitHub CMS build and configure the host's pnpm overrides using the [TanCRM installation guide](https://github.com/TanCommerce/tancrm/blob/main/packages/core/README.md#install). Install the runtime and React packages in the host.

```sh
pnpm add tancrm @tancrm/react react@^19 react-dom@^19
```

Register `tancrmDefinition` and the server-side `tancrm` runtime in the CMS host. Mount the CMS HTTP handler at `/api/cms/v1/ops` and supply authenticated staff sessions with the required CMS and CRM grants.

## Render a staff directory

```tsx
import { ContactDirectory, CompanyDirectory } from "@tancrm/react";
import "@tancrm/react/styles.css";

export function ContactsPage() {
  return <ContactDirectory />;
}

export function CompaniesPage() {
  return <CompanyDirectory />;
}
```

Place these components in authenticated staff routes. The server enforces access on every operation. The host owns identity, routing and storage. Import the stylesheet once in the host's application entry or stylesheet bundle.

## Other workflows

The directory includes staff workflows for tasks, proposals, invoices, reports and incoming activity when configured. The package also exports `ClientPortal`, `LeadForm` and `CustomFieldSettings`. See the [component exports](https://github.com/TanCommerce/tancrm/blob/main/packages/react/src/index.tsx) and [host integration guide](https://github.com/TanCommerce/tancrm/blob/main/README.md) for details.

The [release evidence](https://github.com/TanCommerce/tancrm/blob/main/parity/evidence/released-0.1.0.md) lists tested configurations and limits.

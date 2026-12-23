# TanCRM starter

A local TanStack Start and CMS workspace with private contacts, companies and CRM field screens.

From the repository root, prepare the pinned CMS and install dependencies, then build TanCRM and start the app.

```sh
pnpm run cms:prepare
pnpm install --frozen-lockfile
pnpm run build
pnpm --filter @tancrm/starter dev
```

In a second terminal, run `pnpm --filter @tancrm/starter seed:demo` to add synthetic contacts. Pass the printed origin as an argument if Vite uses another port.

Open the loopback URL printed by Vite. The staff screens are under `/staff/contacts`, `/staff/companies` and `/staff/custom-fields`. Local data is stored in `.data` by the CMS. Set `TANCRM_DATA_DIR` to choose another directory.

## Before deployment

The development server uses the CMS mock staff identity. The production build denies CRM access by default. Replace the development adapter in `src/cms.server.ts` with your authenticated host session, current site membership and per-action grants. Configure production PostgreSQL storage and backups, HTTPS, trusted origins and your deployment adapter. Never expose the mock-auth development server publicly.

This starter does not configure email delivery, external source verification or commerce synchronization. Add those host-owned adapters only after verifying their credentials and permissions.

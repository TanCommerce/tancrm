# PostgreSQL workflow verification

Build the workspace with `pnpm run build` and install the isolated driver with
`pnpm --dir tests/postgres install --ignore-workspace --frozen-lockfile`.

Set `TANCRM_TEST_POSTGRES_URL` to a disposable test server connection with
permission to create and drop databases and install the `pg_trgm` extension.
Then run `node tests/postgres/verify.mjs`.

The runner creates a randomly named database, verifies the connected database
name, and drops only that database after closing its pool. The host uses the
CMS PostgreSQL adapter with a host-owned pool. The checks exercise concurrent
contact writes, rollback, restart, identity, financial, portal, import, API and
native store workflows with synthetic providers. The hosted check runs against
an ephemeral PostgreSQL 17 service. Live provider delivery remains unverified.

To exercise retained package tarballs against the same server, set the variable
when running `sh scripts/verify-retained-candidate.sh <artifact-directory> <cms-directory>`.
The runner installs the pinned PostgreSQL driver into its temporary consumer.

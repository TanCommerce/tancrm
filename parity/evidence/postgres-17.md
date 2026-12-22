# PostgreSQL 17 workflow verification

The [database runner](../../tests/postgres/verify.mjs) creates and removes its
own randomly named test database. The [host harness](../../tests/host/scripts/postgres-workflows.mjs)
uses the CMS PostgreSQL adapter with a host-owned pool and calls the public CRM
operations. The [setup instructions](../../tests/postgres/README.md) describe
the required test-server permissions.

Local verification passed against PostgreSQL 17.12 on macOS. It exercised
concurrent duplicate creation and revision conflicts, transaction rollback,
connection restart, financial and portal workflows, API search and replay,
identity and consent isolation, CSV recovery and native store synchronization.
The hosted check runs the same harness against an ephemeral PostgreSQL 17 service.

The host identities and provider callbacks are synthetic. This check does not
establish live provider delivery, production backup restoration, deployment,
or independent parity approval.

The [retained candidate verifier](../../scripts/verify-retained-candidate.sh) also
passed the same PostgreSQL 17.12 workflows using the 0.1.0 package tarballs
recorded in the [candidate evidence](../candidates/0.1.0-verification-6.md). Set
`TANCRM_TEST_POSTGRES_URL` to include this check when repeating verification.

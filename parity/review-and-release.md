# Review and release gates

The [outcome register](outcomes.md) and [native workflow packet](native-workflows.md) describe current evidence. The baseline reviewer approved comparison scope. Product equivalence and release approval remain pending.

## Independent review

For each required outcome, record the reviewer, date, baseline revision, tested configuration, evidence links, adverse results and accepted differences. Record a decision of accepted, rejected or pending. For bundled workflows identify the qualifying native or direct path. Keep direct compatibility unclaimed until the named service and version have been exercised.

## Release candidate

1. Select and record the exact main revision, package versions and supported host configuration.
2. Run `pnpm run ready` and `pnpm run test:browser` on the candidate. Retain hosted checks and failures for that revision.
3. Install the released artifacts into a clean consumer and repeat the applicable acceptance journeys, including an existing host upgrade. Record artifact identities, commands, results and exclusions.
4. Obtain an independent release decision covering the versions, configurations, outcome decisions and limitations. Record deployment evidence separately for any deployment claim.

The [0.1.0 candidate verification](candidates/0.1.0-verification-3.md) records the latest local artifact identities and clean-consumer verification. The [outcome worksheet](reviews/0.1.0.md) records pending independent decisions. The packages currently remain private. Changesets prepare versions and changelogs. Publication and release artifacts require an explicit release decision. Local tarballs and passing hosted checks do not establish released-package evidence.

The [PostgreSQL 17 verification](evidence/postgres-17.md) records the real-server host check alongside the local PGlite evidence.

The [structured review ledger](reviews/0.1.0.json) and [validation guide](reviews/README.md) support the release gate. The gate remains closed until independent outcome and release decisions are recorded.

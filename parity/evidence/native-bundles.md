# Native bundle packed verification

The [native bundle consumer](../../scripts/consumer-native-bundles.mjs) exercises A03–A05 through the installed package. The [candidate 7](../candidates/0.1.0-verification-7.md) artifacts were verified again with this harness on macOS, Node 26.15.1, pnpm 12.29.0 and the pinned CMS revision. PGlite and PostgreSQL 17.12 passed.

- A03 submits and replays a native enquiry, rejects a spam trap, checks one pending item and denies the disabled workflow.
- A04 records and replays address-bound consent, filters a saved segment, exports it, withdraws consent and confirms replay cannot restore eligibility. A read-only mutation and a disabled workflow are denied.
- A05 records and replays a donation, rejects a conflicting event, reconciles a partial refund and checks the event history and disabled workflow.

The verifier also checks host readiness, distinct email-free contacts and business timeline events. The [retained candidate verifier](../../scripts/verify-retained-candidate.sh) runs the consumer against the two retained tarballs. To repeat, set `TANCRM_TEST_POSTGRES_URL` to a disposable PostgreSQL server and run

```sh
sh scripts/verify-retained-candidate.sh <artifact-directory> <cms-directory>
```

The source and provider identities are synthetic. These results do not establish direct Jetpack Forms, MailPoet or GiveWP compatibility, released-package evidence, deployment or independent equivalence approval.

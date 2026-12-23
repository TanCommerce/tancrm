# TanCRM 0.1.0 public release verification

The public npm packages [tancrm](https://www.npmjs.com/package/tancrm/v/0.1.0) and [@tancrm/react](https://www.npmjs.com/package/@tancrm/react/v/0.1.0) were published from the [selected candidate](../candidates/0.1.0-verification-9.md) on 2026-12-23. The [registry evidence](released-0.1.0.json) records the public tarball URLs, SHA-256 hashes and SHA-512 integrity values. Both downloaded archives match the selected candidate exactly.

The [GitHub publishing attempt](https://github.com/TanCommerce/tancrm/actions/runs/51275543690) failed with npm E404 before publication. The initial publication was completed through an authenticated local npm session with two-factor approval. The public archives have no npm provenance attestation. The selected archive identities and hosted build remain independently traceable through the candidate manifest and CI run.

The released archives passed the clean-consumer workflow on PGlite and PostgreSQL 17.12, including the React rendering and stylesheet checks. The host used the GitHub-built CMS revision `41e86d5baadbfb75f15354a5ce45a790b9bb54e6`. A separate clean pnpm consumer installed both versions directly from npm with the pinned CMS override and passed the workflow and React checks.

Repeat the checks after preparing the pinned CMS.

```sh
TANCRM_TEST_POSTGRES_URL=<isolated-postgres-url> node scripts/verify-released-archives.mjs <candidate-directory> <new-output-directory> <cms-directory>
sh scripts/verify-registry-consumer.sh <cms-directory>
```

The [outcome evidence map](outcome-map.md) identifies the tested subcases. Native source and provider identities are synthetic. Direct WordPress service compatibility, live provider delivery and production deployment remain unverified. The [independent review](../reviews/0.1.0.md) accepted the documented outcomes and release on 2026-12-23.

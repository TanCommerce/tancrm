# Review and release gates

The [outcome register](outcomes.md) and [native workflow packet](native-workflows.md) describe current evidence. The baseline reviewer approved comparison scope. The independent review accepted the 72 scoped outcomes and the 0.1.0 release.

## Independent review

The [candidate review](reviews/0.1.0.md#candidate-review) records approval of the documented comparison. For each required outcome, record the reviewer, date, baseline revision, tested configuration, evidence links, adverse results and accepted differences. Record a decision of accepted, rejected or pending. For bundled workflows identify the qualifying native or direct path. Keep direct compatibility unclaimed until the named service and version have been exercised.

## Release candidate

1. Select and record the exact main revision, package versions and supported host configuration.
2. Run `pnpm run ready` and `pnpm run test:browser` on the candidate. Retain hosted checks and failures for that revision.
3. Install the released artifacts into a clean consumer and repeat the applicable acceptance journeys, including an existing host upgrade. Record artifact identities, commands, results and exclusions.
4. Obtain an independent release decision covering the versions, configurations, outcome decisions and limitations. Record deployment evidence separately for any deployment claim.

The [0.1.0 candidate verification](candidates/0.1.0-verification-9.md) records the selected archive identities and clean-consumer verification. The [outcome worksheet](reviews/0.1.0.md) records the independent decisions. The source packages remain private. Changesets prepare versions and changelogs. Publication requires an explicit release decision. Local tarballs and passing hosted checks do not establish released-package evidence.

The [PostgreSQL 17 verification](evidence/postgres-17.md) records the real-server host check alongside the local PGlite evidence.

The [structured review ledger](reviews/0.1.0.json) and [validation guide](reviews/README.md) support the release gate. The release gate verifies the recorded scoped decisions.

## Hosted candidate archives

The main workflow applies Changesets in its temporary checkout, prepares publishable package metadata, builds both packages and verifies the resulting archives on PGlite and PostgreSQL. The source packages remain private. After the staff browser checks pass, the workflow retains the archives and `manifest.json` as `tancrm-candidate-<revision>` for 30 days. The manifest records the source revision and tree, CMS revision, package versions and SHA-256 digests. Schema 1 archives remain verifiable as historical private candidates. Schema 2 archives use the metadata intended for publication.

Download the artifact from the corresponding successful main run with `gh run download <run-id> --name tancrm-candidate-<revision>`. Run `node scripts/hosted-candidate.mjs verify <directory> <revision>` from the matching checkout to verify the archive identities. Repeat the clean consumer check with `sh scripts/verify-retained-candidate.sh <directory> <cms-directory>`. Set `TANCRM_TEST_POSTGRES_URL` to include the PostgreSQL journey.

The hosted archives are build artifacts. The [public release evidence](evidence/released-0.1.0.md) and [independent decision](reviews/0.1.0.md#release-decision) establish the 0.1.0 release. Deployment remains unverified.

The [first hosted candidate](evidence/hosted-candidate-3534507.md) records the successful run, archive hashes and download command.

The [public release verification](evidence/released-0.1.0.md) records the published archives and registry consumer checks.

## Released archive verification

After an approved publication, download the selected candidate and run `node scripts/verify-released-archives.mjs <candidate-directory> <new-output-directory> <cms-directory>` with `TANCRM_TEST_POSTGRES_URL` set to an isolated PostgreSQL database. The verifier checks the public npm registry metadata, archive hashes and integrity, then runs the clean consumer on PGlite and PostgreSQL. A successful run retains the downloaded archives and `release-evidence.json` in the output directory. The CMS directory must contain the candidate's pinned revision. This command does not publish packages or record independent decisions. Registry availability and a matching released version are required.

## Public npm publication

The manual [publish workflow](../.github/workflows/publish.yml) accepts a successful main CI run containing the selected candidate. It checks the run identity, review ledger, archive hashes and public package metadata before publishing those exact archives. An existing version is accepted only when its public registry archive matches. Publication is serialized and can resume after a partial publish.

Configure npm trusted publishing for both `tancrm` and `@tancrm/react` with GitHub owner `TanCommerce`, repository `tancrm` and workflow `publish.yml`. npm requires an existing package to configure trusted publishing. Initial publication requires an authorized npm account and any required two-factor authentication. The workflow uses GitHub OIDC and requires no npm token in the repository. Dispatch only after the release decision and candidate selection are recorded. Verify the public archives using the command above after publication.

The release workflow runs the public verifier after either publish path succeeds.
It uses the retained main CI candidate and checks the independent approval ledger
for a reviewed release. Registry downloads retry transient responses up to 12
attempts per request. Archive identity, integrity and consumer failures fail the
release verification. A successful run retains both public archives and
`release-evidence.json` for 30 days. Use the release workflow's `verify_only`
input with the approved 0.1.3 candidate run to repeat the check without publishing.

On GitHub Actions, the public verifier also builds a standalone staff host
from the two downloaded archives. It checks React directory rendering and
styles, staff write restrictions and site isolation over HTTP, and restores
a PostgreSQL backup into a separate database. The PGlite consumer exercises
installation migration upgrade, replay, and rollback against a reconstructed
legacy record. The evidence artifact records the checks that ran.

To repeat the clean host checks locally, put PostgreSQL 17 tools on PATH and
set `TANCRM_VERIFY_PUBLISHED_HOST=1` when running the verifier. Keep the
consumer database and rehearsal ports separate. The rehearsal defaults to
HTTP port 4183 and PostgreSQL port 55483. Override them with
`TANCRM_PILOT_HTTP_PORT` and `TANCRM_PILOT_POSTGRES_PORT` if needed.

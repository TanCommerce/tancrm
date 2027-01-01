# TanCRM handoff

Read the [constitution](.specify/memory/constitution.md) and run the [local checks](README.md) before extending the plugin. This is a separate project. Leave TanCommerce and the upstream CMS checkout untouched. Reuse the public CMS operation registry, collection hooks and scoped authorization. Hold the host responsible for its identities and storage.

## Local Spec Kit work

Spec Kit 1.5.0 was initialized with the Codex skills integration and sequential numbers. The local feature pointer selects 003. As in TanCommerce, specs, generated tooling and local pointers are ignored. A fresh Git checkout alone will not restore those files. Keep the local specs when moving this workspace.

| Local path                                             | Use                                                      |
| ------------------------------------------------------ | -------------------------------------------------------- |
| `specs/001-jetpack-crm-parity/spec.md`                 | User journeys and comparison rules                       |
| `specs/001-jetpack-crm-parity/roadmap.md`              | Milestones, dependencies and acceptance                  |
| `specs/001-jetpack-crm-parity/inventory/core.md`       | Source-indexed outcomes for the base and bundled modules |
| `specs/001-jetpack-crm-parity/inventory/extensions.md` | Commercial candidates outside the bundled baseline       |
| `specs/001-jetpack-crm-parity/evidence/decision.md`    | Current limits and review blockers                       |
| `specs/002-private-contacts/tasks.md`                  | First implementation tasks                               |
| `specs/002-private-contacts/evidence.md`               | Verification and exclusions                              |
| `specs/003-staff-contact-directory/tasks.md`           | Staff directory and editor                               |
| `specs/003-staff-contact-directory/evidence.md`        | HTTP and host verification                               |

Run the archive audit with Python 3 and the original, unchanged ZIP.

```sh
python3 specs/001-jetpack-crm-parity/audit.py "$HOME/Downloads/zero-bs-crm.6.8.7.zip"
```

## Staff contacts

The optional React screen and [Start test host](tests/host/src/routes/contacts.tsx) cover the directory, creation and revision-aware editing parts of H01, H03 and C01–C03. Run the [browser checks](README.md#run-the-browser-checks) in addition to ready for these workflows. Keep identity isolation, full lifecycle coverage, email-free records, aliases, custom fields and merging as separate Spec Kit work. Apply the email reuse follow-up when real identity and consent records exist.

The isolated reference comparison and independent inventory approval cover Jetpack CRM 6.8.7, revision 0.3. Verify the approved manifest before extending the comparison. Keep the original snapshot intact. The coverage audit checks structure only. The released parity decision and its limits are recorded below.

## Released parity baseline

The [0.1.3 closeout](parity/reviews/0.1.3.md) closes all 72 scoped outcomes against Jetpack CRM 6.8.7 inventory 0.3. Both public npm archives passed digest and clean consumer checks against the pinned CMS build.

The [0.1.0 release decision](parity/reviews/0.1.0.md) accepts the 72 documented outcomes for the tested native configurations. The [public archive verification](parity/evidence/released-0.1.0.md) records npm hashes and consumer checks against the pinned GitHub CMS build. Direct WordPress service compatibility, live provider delivery and deployment remain unverified. Run `pnpm run parity:release-gate` to validate the decision ledger.

The [0.1.2 trusted publishing evidence](parity/evidence/npm-trusted-publishing-0.1.2.md) records the version-only release and GitHub Actions provenance for both packages.

Run the [local staging pilot](pilots/staging/README.md) to rehearse real staff credentials, PostgreSQL access, and backup restoration with the public 0.1.3 packages.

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

## Next increment

Continue the 003 staff directory and editor against H01, H03 and C01–C03. Use the capability read for controls and the four data operations for private contacts. Preserve the existing host routes. Include empty and filtered results, keyboard and mobile access, read-only users, conflict recovery and privacy checks in a real host. Keep email-free records, aliases and merge semantics explicit follow-ons. Record evidence against the affected row IDs.

The isolated reference comparison and independent inventory approval cover Jetpack CRM 6.8.7, revision 0.3. Verify the approved manifest before extending the comparison. Keep the original snapshot intact. The coverage audit checks structure only. No product parity, published package or deployment has been verified.

# npm trusted publishing 0.1.2

Both packages were published from [GitHub Actions](https://github.com/TanCommerce/tancrm/actions/runs/51309699032) on 2026-12-23, before the npm configuration validation deadline. The workflow used GitHub OIDC and published with provenance.

The [successful main CI run](https://github.com/TanCommerce/tancrm/actions/runs/51308696914) retained the candidate from `9367a5d57b06e46c491b67914e4645848d05a9cf`. The release workflow compared every package file with the public 0.1.1 archives and permitted only the package version change.

| Package                                                                    | Public archive SHA-256                                             | Provenance                                                       |
| -------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------- |
| [tancrm 0.1.2](https://www.npmjs.com/package/tancrm/v/0.1.2)               | `3399bd12d2baf960d04eb105017c84c5c351bd51a89a775811ad3e240c3ef355` | [Sigstore log](https://search.sigstore.dev/?logIndex=4563951311) |
| [@tancrm/react 0.1.2](https://www.npmjs.com/package/@tancrm/react/v/0.1.2) | `6198e79c3d5903f369b74d507cc2dc24f040a86a7984b71d21b79f210cff592f` | [Sigstore log](https://search.sigstore.dev/?logIndex=4563952865) |

The public tarballs matched the retained candidate SHA-256 and npm SHA-512 integrity. Both npm provenance statements identify `TanCommerce/tancrm`, `.github/workflows/publish.yml` and `refs/heads/main`, with the publishing run recorded above.

A clean registry install with `--legacy-peer-deps` passed. `npm audit signatures` verified nine registry signatures and three attestations across the installed dependency tree. The CMS peer is supplied from the pinned GitHub build in the main CI consumer checks. The public CMS npm peer remains unavailable.

This version changes package metadata only. The accepted 72-outcome scope remains recorded in [the 0.1.0 decision](../reviews/0.1.0.md).

# Hosted candidate 3534507

The [successful main run](https://github.com/TanCommerce/tancrm/actions/runs/51176185482) built and verified the private 0.1.0 candidates from source `35345072622663c890c769bb5506116f09b4818c`, tree `9257deb9de0cc883147d49b5248d3d72435f7420`. The CMS revision was `41e86d5baadbfb75f15354a5ce45a790b9bb54e6`.

The run passed workspace checks, packed consumers, PostgreSQL workflows and desktop and mobile browser checks. It applied Changesets in the temporary checkout and verified the resulting archives on PGlite and PostgreSQL. The downloaded manifest and both archive identities were verified against the source revision.

| Archive            | SHA-256                                                            |
| ------------------ | ------------------------------------------------------------------ |
| `tancrm.tgz`       | `da6bf8001436e098ca2b5eaa791a0c3948a8bc4d7029c05dcd172a462e7ec4b9` |
| `tancrm-react.tgz` | `0d3b01240e113b40ef74c06b6d2392b3e81cde8337ec3f45dc510ce9fa4e3f54` |

The Actions artifact was named `tancrm-candidate-35345072622663c890c769bb5506116f09b4818c`, with service digest `sha256:efccce6013066f4a9552325ce856a5c9551be68c523964cc3d57cee7f62d49a1`. Retention is 30 days. The archive hashes match the [local candidate](../candidates/0.1.0-verification-7.md).

Download with `gh run download 51176185482 --repo TanCommerce/tancrm --name tancrm-candidate-35345072622663c890c769bb5506116f09b4818c`. Verify with `node scripts/hosted-candidate.mjs verify <directory> 35345072622663c890c769bb5506116f09b4818c` from the matching checkout.

These are hosted build artifacts. Independent outcome decisions, publication, released package verification and deployment remain pending.

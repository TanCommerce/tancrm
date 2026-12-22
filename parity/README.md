# Jetpack CRM parity evidence

The [0.3 baseline](jetpack-crm-6.8.7/0.3/inventory/core.md) preserves the approved comparison scope for Jetpack CRM 6.8.7. The [manifest](jetpack-crm-6.8.7/0.3/inventory/baseline-0.3.sha256) records the exact files reviewed. The original archive SHA-256 is `fd55998ac7b2179ccc23d131f27dd030ad17bf36b41785e0c2cf3e4b1dffed6b`. Alexander Asomba ([@alexasomba](https://github.com/alexasomba)) approved inventory 0.3 and the runtime comparison for scope on 2026-12-21. The approval covers scope only.

Run `node scripts/check-parity-baseline.mjs` to verify the frozen files. The snapshot preserves original Spec Kit links and historical observations. Some links refer to the local Spec Kit workspace. The current public evidence and claim limits are recorded in the [outcome register](outcomes.md).

Review the [native workflow packet](native-workflows.md) and [release gates](review-and-release.md) before recording decisions.

The local Spec Kit working files remain under `specs/`. Changes to the approved baseline require a new revision and review. A passing hash check establishes file integrity only.

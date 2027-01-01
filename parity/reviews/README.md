# Independent review records

The [0.1.3 closeout](0.1.3.md) records all 72 accepted outcomes and links the public npm verification. The automated ledger described below validates the historical 0.1.0 decision.

The [worksheet](0.1.0.md) is the human review guide. The
[structured ledger](0.1.0.json) records decisions for the release gate.
Keep both aligned when recording a decision. Use `reviewer · YYYY-MM-DD` in the worksheet reviewer column for accepted or rejected decisions.

Use the [outcome evidence map](../evidence/outcome-map.md) to locate specific test subcases and missing stages. It provides review leads and does not record independent decisions.

The [selected candidate](../candidates/0.1.0-verification-9.md) identifies the publishable archives for this ledger. The [released archive evidence](../evidence/released-0.1.0.md) records verification of the published artifacts.

The optional `candidateReview` record captures an independent review of the documented candidate scope. It does not satisfy the final outcome or release gates. Update the record when the candidate revision changes.

Run `pnpm run test:parity-review` to validate the ledger, evidence references and their tests.
Run `pnpm run parity:release-gate` to require independent acceptance of every
outcome and the release. The recorded scoped decisions must pass the release gate.

For each accepted outcome, record the reviewer, ISO date, candidate source
revision, tested configuration, adverse results and accepted differences.
Add evidence references under `workspace`, `packed`, `host`, `hosted` and
`released`. Use repository-relative paths or HTTPS links. For bundled outcomes
A03–A05 and W01–W06, record `path` as `native` or `direct`. A direct path also
requires `direct.service`, `direct.version` and `direct.evidence`.

For an accepted release, record its reviewer, ISO date, source revision,
evidence reference and both released artifact SHA-256 values under
`release.artifacts`. They must match the candidate identities. Record rejected
decisions and their findings as well. Keep pending decisions until the required
review and evidence are available.

The validator checks record completeness and local reference existence. Reviewers
must verify evidence accuracy, independence, published artifact identities and
the claimed configuration. Passing validation alone establishes none of those
facts.

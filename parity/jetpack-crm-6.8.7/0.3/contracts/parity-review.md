# Parity review contract

## Inventory and observations

Classify every bundled module and cross-cutting behavior. Compare roles, defaults, settings, state changes, side effects, exports and disabled behavior. Record source locations and independent expected outcomes. Investigate dynamic registrations, documentation differences and unclassified features. Reopen review when scope or version changes.

For each required row use synthetic identifiers and the [evidence stages](../data-model.md#evidence-stages). Retain reproducible commands, revision, configuration, allowed and adverse results, exclusions and reviewer. Preserve failures even if another path works. Redact personal data and credentials. Verify user-facing claims in an accessible staff or client flow and a representative host. Check generic reads, files, logs, queues and exports. Provider effects require correlated observations from the provider in the claimed environment.

## Bundled workflows

Compare each Jetpack Forms (A03), MailPoet (A04), GiveWP (A05) and WooSync (W01–W06) workflow, including disabled behavior. Record both paths separately for each row and configuration.

| Path | Required proof | Permitted conclusion |
| --- | --- | --- |
| Direct connector | Exercise the original named service and version. Capture positive, denial, retry and failure cases as applicable. | Satisfies the demonstrated workflow and supports direct compatibility only within tested versions and configurations. |
| Native equivalent | Identify the TanStack implementation and demonstrate the same required successes and adverse outcomes. Record differences, unsupported behavior and an independent reviewer’s decision. | A reviewed equivalent satisfies that workflow. Any claim about connecting to the original service still needs direct proof. |

One qualifying path per required outcome is sufficient for the workflow comparison. A host disabling an adapter never removes that obligation. If neither path qualifies, record the gap and block unrestricted parity. A failed direct check stays visible even if a native equivalent qualifies. Never substitute an unrelated paid feature. For incoming activity apply [S5](../evidence/scenarios.md#s5--incoming-identity-and-replay) on either path.

## Decision

- **Blocked** while inventory review is pending, a required outcome or configuration lacks a qualifying path, or required evidence is unknown, partial, failed or unsupported. Explain skips and restrict claims to demonstrated configurations.
- **Eligible for review** once an independent reviewer approves the current inventory after reference checks and all required outcomes have passing local workspace, local packed consumer, integrated host, hosted checks and released package evidence. Require provider proof for claimed external effects.
- **Verified** only after an independent release decision records the version, configurations, evidence and limitations. Deployment claims additionally require deployed evidence.
- **Withdrawn** for affected configurations if verified behavior regresses. Recheck evidence before a new decision.

Verify core before claiming parity for any optional commercial product. Each such product needs a separate versioned comparison and decision.

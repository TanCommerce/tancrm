<!--
Sync Impact Report
Initial version 1.0.0. Introduces principles I–V, product boundaries, evidence and governance.
No prior principles or sections removed. No unresolved template values.
-->

# TanCRM Constitution

## Core Principles

### I. Build a native, independent CMS plugin

TanCRM MUST work without commerce, WordPress, paid extensions or provider credentials.
Use public TanStack CMS contracts for schema, operations, actors and storage. Keep the
definition import free of the server engine. The host owns identity, routing, persistence
and secrets. Document the exact upstream revision and test composition with host data.

### II. Protect customer records

Every operation MUST enforce a server-derived actor and allowed scope. Deny by default.
Contacts, staff, clients, shoppers, integrations and agents are distinct. Linking records
MUST NOT grant access. Test denied reads and writes, including indirect access through
search, exports, files, audit history and generic CMS surfaces as each becomes relevant.
Keep credentials and customer data out of examples, logs and evidence.

### III. Preserve history and business integrity

Validate at the server boundary. Attribute changes, reject stale edits and prove replay or
conflict handling where writes cross systems. Marketing consent requires its own evidence.
Compute amounts in currency-specific integer minor units from trusted facts. Only the
authority responsible for settlement can confirm payment or refunds. Verify external events,
deduplicate effects and reconcile failures before reporting success.

### IV. Measure parity by outcomes

Each target MUST name the reference version, source, owner, allowed and adverse scenarios
and limitations. Keep bundled modules in scope even when the host opts out. Track paid
extensions separately. Use original implementations. A workflow can differ from its
WordPress counterpart when the outcome is demonstrably equivalent. Explicitly record gaps.
Require reviewed core coverage before claiming extension parity.

### V. Test each increment

Start with a failing public behavior test, implement the smallest useful increment, then
verify against the pinned CMS where relevant. Record local, integrated host, hosted checks,
released package and deployed evidence separately. Missing evidence remains unknown.

## Product boundaries

Core owns customer relationships. Adapters for commerce, email and external services MUST
be optional. Never turn staff actions into public content or forward CRM writes to a store
checkout. Use public CMS UI primitives when building staff screens and preserve host routes.

## Workflow and evidence

Use Spec Kit for the roadmap and scoped features. Link requirements, inventory IDs, tasks
and results. Record a reproducible test and limitations for each completed slice.
Use synthetic fixtures. Migrations require counts, relationship reconciliation, retry
and a restore rehearsal. Release claims require independent review and artifact checks.

## Governance

Plans and changes MUST be checked against these principles. Amend by recording rationale,
affected contracts, transition steps and review in the project history. Increment the major
version for incompatible changes, minor for added principles and patch for clarifications.
Recheck affected evidence after an amendment or baseline change.

**Version** 1.0.0 | **Ratified** 2026-12-21 | **Last Amended** 2026-12-21

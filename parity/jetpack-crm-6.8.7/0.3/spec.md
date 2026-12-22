# Feature specification — Jetpack CRM parity for TanStack CMS

Created 2026-12-21 · Draft comparison · Reference [Jetpack CRM](https://wordpress.org/plugins/zero-bs-crm/) 6.8.7

A small team should be able to follow a customer from first enquiry to a reconciled invoice in its own CMS. This feature establishes the comparison, scenarios and decision rules for building that product. Delivery proceeds by separately tested workflows.

## Clarifications

### Session 2026-12-21

- Q: What should count as parity for Jetpack CRM’s bundled WordPress integrations? → A: A reviewed native equivalent can satisfy each bundled workflow. Direct compatibility requires separate proof.
- Q: When may incoming activity from a form, import or store be linked to an existing contact automatically? → A: Only with a verified identity link. Hold email-only matches for staff review without changing the contact.

## User scenarios & testing

### User story 1 — Manage relationships without a store (P1)

A staff member needs a complete record to avoid duplicate follow-ups. Independently test a fresh site with commerce disabled.

1. **Given** an empty site, **when** staff capture a lead, associate two companies and add a private note and a follow-up, **then** the lead appears once in the matching segment with its history and next action.
2. **Given** an existing customer, **when** a public form repeats their email, **then** record one enquiry per distinct submission without disclosing a match. Without a verified identity link, keep it pending for authorized staff and leave the existing record and its history untouched.
3. **Given** restricted staff, a client or another site's user, **when** they seek a private record or export, **then** deny every unauthorized field and action.

### User story 2 — Send a quote and account for payment (P1)

A service business needs accurate balances and a private client experience. Independently test two unrelated clients with one quote each.

1. **Given** a sent quote, **when** its client accepts twice, **then** record one acceptance and allow staff to issue one linked invoice. A different client sees neither the quote nor its file.
2. **Given** a 100.00 USD invoice, **when** staff record a confirmed 60.00 receipt and a 10.00 refund, **then** show 50.00 outstanding. A duplicate receipt, failed payment or different currency cannot silently change that amount.
3. **Given** an email failure, **when** staff retry, **then** retain a visible failure and retry history without repeating a business effect.

### User story 3 — Move and synchronize customer records (P2)

An operator needs to migrate and optionally connect a store without losing history. Test on a disposable copy.

1. **Given** five source rows, three company links, one conflicting identity and two currencies, **when** importing twice, **then** reconcile every source row and link, quarantine ambiguity and report unchanged totals by currency on the second run.
2. **Given** a connected store, **when** an import stops mid-page and a refund arrives twice, **then** resume without duplicate transactions. Under the default removal policy a duplicate deletion and an older update leave the transaction and any linked invoice marked Deleted with their history intact. Disconnecting leaves the CRM usable and the store unchanged.

### User story 4 — Decide what is actually ready (P1)

A maintainer needs to distinguish a working example from released parity. Independently trace any roadmap item to a reference and a test.

1. **Given** an undocumented bundled module or a local-only result, **when** reviewing a release claim, **then** block it with the specific missing evidence.
2. **Given** a paid extension, **when** reviewing core coverage, **then** keep its claim separate and disclose any unavailable configurations.

### Edge cases

Include anonymous discovery through search, stale updates, deleted or ambiguous contacts, mixed currencies, consent withdrawal after scheduling, revoked links, partial import failures and out-of-order store events.

## Requirements

### Functional requirements

- **FR-01** Inventory versioned behavior for setup, roles, contacts, companies, segmentation, history, forms, files, tasks and messaging. Include a standalone journey and access denial for each sensitive action.
- **FR-02** Specify quotes, invoices, statements, transactions, client access and reporting. Include independent expected totals, ownership and replay cases.
- **FR-03** Define import, export, restore and integration checks. Keep commerce synchronization optional at installation. For WooSync, Jetpack Forms, MailPoet and GiveWP, compare each required workflow against a tested direct connector or an independently reviewed native equivalent. Record differences, unsupported cases and evidence separately per source.
- **FR-04** Give every target a source, accountable component, dependency, milestone, allowed outcome, negative case and evidence state. Explicitly list unsupported or unclassified behavior.
- **FR-05** Separate the bundled comparison from optional paid products. Require independent inventory review and released verification before claiming core parity, then review extension claims individually.
- **FR-06** Show the first independently testable increment, its limits and the remaining work. A local observation must never change the release state by itself.
- **FR-07** For forms, imports and store synchronization, link incoming activity automatically only when a verified identity from that source is already bound to exactly one contact on the same site. An email match alone, even a unique one, or conflicting identity evidence requires authorized staff review. Retain the incoming item once without changing the existing contact or attaching activity while review is pending. Linking grants neither portal access nor marketing consent.

### Key entities

A verified identity link binds a person’s established identity at a specific source to one contact within a site. A matching email alone cannot establish that link. A distinct incoming item retains its source identity and one linked or pending outcome across retries. A baseline identifies the reference edition. A capability describes one comparable outcome. A scenario sets actor, inputs and expected results. Evidence records what ran and where. A claim joins the required capabilities, configurations and approval decision.

## Success criteria

### Measurable outcomes

- **SC-01** Each bundled module is accounted for exactly once in the module index, including hidden and disabled options. All inventoried capabilities resolve to a source and milestone.
- **SC-02** The four journeys each have a reproducible positive and adverse comparison. A reviewer can determine the 50.00 balance, five import dispositions and the correct number of repeated effects without consulting the implementation.
- **SC-03** Missing coverage, missing release proof and missing review each block a parity claim. An equivalent qualifies only when a reviewer confirms the same required outcomes and failure cases. A claim of direct compatibility requires tests against the named service and version. No paid feature can compensate for a missing bundled capability.
- **SC-04** A contributor can locate the next scoped feature and distinguish planned, tested and released outcomes for every milestone.
- **SC-05** For each of the three sources, replay the same item twice. An unambiguous verified link yields one linked activity. An email-only or conflicting match yields one pending item, zero linked activities and no change to the existing contact. Neither path changes access or marketing consent.

## Assumptions

The supplied archive defines the baseline. Commercial extensions are discovery candidates only. WordPress screens, hooks and storage layouts are outside the compatibility promise. A host can use TanCRM without WordPress. Direct WordPress connections are optional for core parity. The inventory is open to correction until approved. This comparison does not itself deliver all four journeys.

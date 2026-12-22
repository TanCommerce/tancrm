# Bundled comparison · 6.8.7 · draft revision 0.3

[Source provenance](../research.md) · [Settings census](settings.md) · [owners and dependencies](../roadmap.md) · [observations](../evidence/decision.md)

## Module index

Eleven entries come from includes/ZeroBSCRM.Core.Extensions.php lines 1085–1149. The portal, MailPoet and GiveWP initializers add three. WooSync registers twice under one key. Hidden CSV Importer Lite is included. A module key identifies a comparison obligation even when the host elects to disable it.

| Key | Anchor outcome |
| --- | --- |
| csvimporterlite | I01 |
| api | A01 |
| cal | T01 |
| quotebuilder | Q01 |
| invbuilder | B01 |
| pdfinv | B04 |
| forms | F01 |
| transactions | R01 |
| b2bmode | C09 |
| jetpackforms | A03 |
| woo-sync | W01 |
| portal | P01 |
| mailpoet | A04 |
| givewp | A05 |

## Required outcomes

Sources without a slash expand to `includes/ZeroBSCRM.<name>.php` under zero-bs-crm. Line references apply to the supplied ZIP. The tests describe desired outcomes, including stronger safeguards and native equivalents to review. The [isolated reference run](runtime-review.md) compares selected defaults, role checks, contact matching and order removal. All product evidence starts unknown except for specific results recorded in the decision log.

H03, C02, C07, F02, I02 and W02 include TanCRM safeguards. Verify the [staff grants](../../002-private-contacts/contracts/operations.md#host-grant-matrix), [email ownership](../../002-private-contacts/quickstart.md#email-reuse) and [incoming identity cases](../evidence/scenarios.md#s5--incoming-identity-and-replay) separately from reference behavior. For A03–A05 and W01–W06, apply the [two evidence paths](../contracts/parity-review.md#bundled-workflows) per workflow. Every row remains required regardless of a host’s adapter choices.

| ID | Gate | Reference | Observable result | Adverse or retry check |
| --- | --- | --- | --- | --- |
| H01 | M01 | OnboardMe | Configure a clean host with CRM alone | Repeat setup without changing host records |
| H02 | M01 | Core.Extensions:1085 | Toggle bundled features independently | Disabled features expose no actions |
| H03 | M01 | Permissions:730 | Require read for lookup and search, both grants for writes | Deny every write-only action and read-only mutation without exposing matches |
| H04 | M01 | Config.Init:296 | Configure statuses and display defaults | Preserve existing records on option change |
| H05 | M01 | Migrations | Upgrade an existing installation | Restore a failed migration |
| H06 | M01 | SystemChecks | Surface actionable environment checks | Redact secrets and record contents |
| C01 | M02 | DAL3.Obj.Contacts:2447 | Create and reopen a lead with primary email | Deny unauthorized discovery |
| C02 | M02 | DAL3.Obj.Contacts:2648 | Retain identity and history, allow old email reuse after committed change | Reject stale changes and collisions, preserve reservation on rollback |
| C03 | M02 | DAL3.Obj.Contacts:1079 | Search and filter before stable pagination | Empty and last pages return no extra rows |
| C04 | M02 | DAL3.Obj.Contacts:4701 | Resolve aliases and a primary address | Ambiguous alias requires resolution |
| C05 | M02 | DAL3.Obj.Contacts:2649 | Support configured email-free contacts | Do not combine two blank emails |
| C06 | M02 | DAL3.Obj.Contacts:4507 | Assign and reassign ownership | Deny assignment outside scope |
| C07 | M02 | DAL3.Obj.Contacts:4263 | Attach activity only to one verified site and source binding | Keep email-only or conflicting matches pending without altering history, access or consent |
| C08 | M02 | DAL3.Fields | Configure fields, labels and visibility | Reject invalid values and hide protected fields |
| C09 | M02 | DAL3.Obj.Contacts:3727 | Link a person to multiple companies | Unlink one while retaining other associations |
| C10 | M02 | DAL3.Obj.Companies | Edit a company and list associated people | Removing a company must not silently erase people |
| C11 | M02 | DAL3.Obj.Addresses | Retain separate billing and shipping details | Partial edits preserve unrelated address data |
| C12 | M02 | DAL3.Obj.Contacts:3858 | Delete with explicit relationship handling | Deny stale or unauthorized deletion |
| C13 | M02 | DAL3.Obj.Contacts:2447 | Consolidate duplicates into a chosen primary per merging guide | Require preview of lost values and retain provenance |
| C14 | M02 | List.Columns | Choose saved columns and sort order | No hidden field leaks via list customization |
| G01 | M03 | DAL3.Obj.Contacts:3657 | Attach and remove tags | Repeated tagging is idempotent |
| G02 | M03 | TagManager | Rename and manage shared tags | Detect conflicting labels |
| G03 | M03 | includes/jpcrm-segment-conditions.php:16 | Filter by status, name, email, creation, last contact and tag inclusion or exclusion | Check boundary dates and missing values |
| G04 | M03 | DAL3.Obj.Segments:560 | Preview and save all/any segments | Refresh after membership changes |
| G05 | M03 | DAL3.Obj.Logs | Display chronological notes and activity | Internal entries stay hidden from clients |
| G06 | M03 | FileUploads:327 | Store and retrieve protected attachments | Deny forbidden types and direct ungranted downloads |
| T01 | M03 | DAL3.Obj.Events:1048 | Schedule, assign and complete work against a person or company | Prevent unauthorized reassignment |
| T02 | M03 | List.Tasks | List tasks by time and completion | Preserve local day boundaries |
| T03 | M03 | CRON:155 | Deliver a due reminder for an open task | Skip completed work and handle failed attempts |
| F01 | M04 | Forms | Configure and place a lead form | Disabled forms reject submissions |
| F02 | M04 | AJAX:1253 | Capture one enquiry per submission using C07 | Replays leave one linked or pending item without overwriting status or owner |
| F03 | M04 | AJAX:1355 | Apply spam protections before lead creation | Reject a trap submission without a data change |
| E01 | M05 | Mail | Send a single contact message through the configured service | Missing transport gives a visible failure |
| E02 | M05 | includes/jpcrm-mail-templating.php | Render event-specific email templates | No unresolved private placeholders cross recipients |
| E03 | M05 | MailTracking:181 | Distinguish send history and optional open observations | Missing opens cannot prove failure |
| E04 | M05 | DAL3.Obj.Contacts:5163 | Respect contact mail suppression | Withdrawal after scheduling blocks marketing |
| E05 | M05 | InternalAutomatorRecipes:119 | Append built-in activity on business events | Replayed events produce one effect |
| E06 | M05 | InternalAutomatorRecipes:934 | Recompute segments after related record changes | Recover after interrupted refresh |
| Q01 | M06 | DAL3.Obj.QuoteTemplates | Provide one initial example and a reusable proposal template | Repeated setup adds no duplicate and editing preserves accepted history |
| Q02 | M06 | QuoteBuilder | Draft, preview and send a client quote | Drafts remain private |
| Q03 | M06 | AJAX:1070 | Record acceptance by the intended client | Reject foreign, invalid and duplicate acceptance |
| B01 | M06 | DAL3.Obj.Invoices:2589 | Issue a numbered invoice with priced items | Client cannot substitute totals |
| B02 | M06 | DAL3.Obj.LineItems | Preserve quantities, prices and fees | Reject invalid amounts |
| B03 | M06 | DAL3.Obj.Invoices:2655 | Reconcile fixed and percentage discounts, tax and shipping | Exclude ineligible fees and test rounding |
| B04 | M06 | InvoiceBuilder:215 | Produce a private printable invoice and statement | Reject access to another client's copy |
| B05 | M06 | Core.Extensions:1111 | Produce a quote PDF | Verify that disabled generation cannot leak files |
| R01 | M07 | DAL3.Obj.Transactions | Link a dated receipt to a client and invoice | Deduplicate an external receipt |
| R02 | M07 | DAL3.Obj.Invoices:3135 | Compute outstanding balance after receipts and reversals | Separate failed or mixed-currency records |
| R03 | M07 | Config.Init:316 | Classify transaction status and counted value | Reconcile status changes without double counting |
| P01 | M08 | includes/jpcrm-portal-identity.php | Bind a client login to a verified contact | Reject ambiguous and revoked bindings |
| P02 | M08 | modules/portal/class-client-portal.php:223 | Client updates allowed details | Reject hidden and read-only fields |
| P03 | M08 | Permissions:1192 | View only own eligible quotes and invoices | Deny drafts, expired links and mismatched IDs |
| P04 | M08 | modules/portal/templates/transactions.php | Show the client's transaction history | No other client's totals or files |
| P05 | M08 | InternalAutomatorRecipes:1014 | Change portal access based on configured status | Revoke existing access when disabled |
| D01 | M09 | DashboardBoxes:24 | Reconcile growth with dated contact counts | Exclude unrelated sites and invalid dates |
| D02 | M09 | DAL3.Obj.Contacts:1079 | Compare contact value with source transactions | Separate refunds and currencies |
| I01 | M10 | CSVImporter:143 | Preflight and map incoming rows | Report malformed rows with no partial identity |
| I02 | M10 | CSVImporter:620 | Resolve existing matches using C07 and explicit review | Retry a row without duplicate activity, pending items or field loss |
| I03 | M10 | DAL3.Export:137 | Export selected fields and segment rows | Exclude protected columns |
| I04 | M10 | DAL3.Export:38 | Produce spreadsheet-safe output | Neutralize formula-like cell prefixes |
| I05 | M10 | ExternalSources | Reconcile source links on migration | Quarantine conflicts and rehearse rollback |
| A01 | M11 | API:302 | Map authenticated lookup and creation operations | Reject revoked grants, wrong methods and unscoped writes |
| A02 | M11 | REST:44 | Compare search and versioned contact reads | Disabled paths stay closed |
| A03 | M11 | Jetpack:67 | Capture valid enquiries for the Jetpack Forms workflow using C07 | Skip spam and deduplicate delivery |
| A04 | M11 | modules/mailpoet/includes/class-mailpoet.php:712 | Reconcile subscriber lists and export segments for the MailPoet workflow | Replays never restore withdrawn consent |
| A05 | M11 | modules/givewp/class-jpcrm-givewp.php:81 | Link donors and donation status for the GiveWP workflow | A duplicate update cannot count twice |
| W01 | M12 | modules/woo-sync/includes/class-woo-sync-background-sync-job.php:371 | Backfill local and remote store pages | Reconcile orders missed during startup and resume mid-page without duplicate effects |
| W02 | M12 | modules/woo-sync/includes/class-woo-sync-background-sync-job.php:1010 | Resolve guest and account activity using C07 | Retain one pending conflict and preserve curated fields on replay |
| W03 | M12 | modules/woo-sync/includes/jpcrm-woo-sync-default-settings.php:12 | Apply configurable product, coupon and address mappings | Disabled mapping leaves existing data alone |
| W04 | M12 | modules/woo-sync/includes/jpcrm-woo-sync-default-settings.php:22 | Project orders with optional invoice generation | Repeated order cannot issue a second invoice |
| W05 | M12 | modules/woo-sync/includes/class-woo-sync-background-sync.php:557 | Reconcile status, trash, recovery, deletion and refunds | Preserve history on default deletion and prevent stale recreation |
| W06 | M12 | modules/woo-sync/includes/class-woo-sync-segment-conditions.php | Segment customers by order activity | Exclude unmatched customers and test zero orders |

C13 includes a [guide-only merge target](https://kb.jetpackcrm.com/knowledge-base/contact-merging/). Review real merge semantics separately from add/update. B05 is a registered capability description. I05 includes additional target migration requirements. W05 also uses `modules/woo-sync/includes/class-woo-sync-background-sync-job.php:2071` for refunds and the [removal settings](settings.md) for deletion. Record each tested store and configuration. A reviewed native equivalent can meet a WooSync workflow. Claiming WooCommerce compatibility requires direct tests for the named version. The [runtime comparison](runtime-review.md) adds setup and startup checks to Q01 and W01. Equivalence decisions, deployment-specific flags, dynamic fields, legacy endpoint details, translations, portal file visibility and provider dispatch remain review items.

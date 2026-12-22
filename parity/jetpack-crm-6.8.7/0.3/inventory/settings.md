# Settings census · Jetpack CRM 6.8.7

The [archive check](../audit.py) counts 167 distinct-by-file literal keys over the ranges below. It matches single-quoted array entries indented by one tab. Nested fields, filters, installation-time changes, add-ons and dynamically constructed settings require separate review. Keys include internal state and shared hooks for paid products. They are not a count of independent CRM features.

| File under zero-bs-crm | Lines | Keys | Main review targets |
| --- | --- | --- | --- |
| includes/ZeroBSCRM.Config.Init.php | 65–456 | 143 | Base workflows, role constraints, rendering and module activation |
| modules/woo-sync/includes/jpcrm-woo-sync-default-settings.php | 1–31 | 14 | W01–W06, per-store settings and connector state |
| modules/mailpoet/includes/jpcrm-mailpoet-default-settings.php | 1–24 | 10 | A04, list mapping, deletion policy and resume state |

## Runtime reconciliation

The [controlled installation](runtime-review.md) exposed 144 base keys, including all 143 declared keys and the installed quote-template IDs under `quotes_default_templates`. See `includes/ZeroBSCRM.DAL3.Helpers.php` lines 7640–7699. Both tested WooCommerce storage modes returned all 14 WooSync keys. Only the 10 declared defaults could be inspected for MailPoet without its service plugin. The 167-key archive count remains unchanged.

## Source observations and verification still required

| Range in Config.Init.php | Outcome IDs | Configuration to exercise |
| --- | --- | --- |
| 67–102 | H01–H06, C06, C11, G06 | Check installation state, visibility, address and owner controls, file type policy. Per-user contacts and task ownership start disabled in this array. Treat WordPress takeover and branding as platform differences. |
| 122–134 | E05–E06, G05 | Compare activity for each enabled business event. Campaign-specific hooks alone do not demonstrate a campaign engine. |
| 137–181 | C01, C08, C14, Q01 | Business identity, field visibility and order, search, status and funnel options. Lead is the configured default. Compare configurable labels against the first two fixed TanCRM statuses. |
| 184–199 | B03, R03, D02 | Currency presentation, decimal places and quick filters. Confirm stored amounts independently of formatting. |
| 205–214 | H06, C09 | Treat licensing state as host-specific. Verify company terminology and behavior separately. |
| 217–242 | Q02, B01–B05 | Reference series, logo, taxes, discounts, shipping, statement layout, payment instructions and sender identity. Check numbering on concurrent issue and retry. |
| 247–253 | R01–R03 | Compare paid dates, included statuses, transaction fees, tax, discount and net. A reporting filter does not prove settlement. |
| 256–269 | F03, P01–P05 | Inspect bot checks, linked identities and portal field restrictions. Easy access and automatic portal users start off. Verify actual entitlement for portal file features. |
| 276–291 | E01–E04, C08 | Compare tracking, suppression and sender setup. Reference tracking flag is on. Keep secrets outside CRM documents and require separate consent decisions. |
| 342–353 | H02 | Quotes, invoices, forms, PDF, CSV Lite, portal, custom fields, tasks, transactions, Jetpack Forms and B2B flags are on. API flag is off. Activation can still vary by installation. |
| 358–366 | B04, B05 | Payment extension configuration does not establish included gateway support. Check installed fonts and document rendering. |
| 370–451 | C14, C10 | Review stored custom views and company columns against field visibility. |

WooSync flags start with shipping copy and invoice creation off and product and coupon tagging on. In `modules/woo-sync/includes/jpcrm-woo-sync-default-settings.php` lines 27–28, both trash and deletion default to `change_status`. In the same directory `class-woo-sync-background-sync.php` lines 556–566 set the transaction and any linked invoice to Deleted. Compare no-action and hard-delete-with-log policies separately. [S3](../evidence/scenarios.md#s3--migration-synchronization-and-restore) uses the default status policy with invoice creation explicitly enabled in a separate copy. The reference run observed trash, recovery, deletion and simulated duplicate callbacks. Delayed full order payloads still require separate evidence. Test opt-in and opt-out against the [documented settings](https://kb.jetpackcrm.com/knowledge-base/woocommerce-sync-settings/). MailPoet starts with all lists, tagging and activity logging on and no deletion action. Reconcile partial imports and consent changes. Independent review and service-level checks remain open.

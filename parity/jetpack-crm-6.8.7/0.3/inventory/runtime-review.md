# Jetpack CRM 6.8.7 runtime comparison

21 December 2026 · 001 T016 · reference runtime · inventory draft 0.3. Independent inventory review is pending. This is a comparison of the original software using synthetic data. TanCRM was absent.

## Reproduce

Use Python 3, Docker, the original [archive](../research.md) and the [WooCommerce 11.3.2 archive](https://downloads.wordpress.org/plugin/woocommerce.11.3.2.zip). From TanCRM’s root run the following with the two local ZIP paths.

```sh
ref=specs/001-jetpack-crm-parity/inventory/runtime
crm="$HOME/Downloads/zero-bs-crm.6.8.7.zip"
woo="$HOME/Downloads/woocommerce.11.3.2.zip"
out=$(mktemp)
python3 -B "$ref/run.py" "$crm" "$woo" > "$out" && python3 -B "$ref/compare.py" "$crm" "$out"
```

The [runner](runtime/run.py) checks both ZIP digests before starting any service. It rejects a substituted CRM file. It pins both container digests, uses a fresh internal network, temporary database and temporary WordPress files. No host directories, published ports or real credentials are needed. The WordPress process runs as a non-root user. Outbound HTTP, automatic updates, cron and mail delivery were disabled. The runner removes its own containers and network on exit. The [probe](runtime/probe.php) uses separate CLI requests for installation, activation, CRM checks, WooCommerce activation, initialization and each order storage mode. The [settings comparison](runtime/compare.py) also works with the retained [synthetic observations](runtime/observations.txt) in place of the temporary output.

Observed WordPress 7.2, PHP 8.3.38 and MariaDB 11.8.10. WooCommerce 11.3.2 used SHA-256 `fc14c4f29b37ce23074bddd243784dcffdd4f991cfe87c24c2a5ff3278881455`. This configuration establishes one reference point. It makes no compatibility claim for TanCRM.

## H01–H04 and Q01 · installation and defaults

- The 14 runtime module keys matched the [index](core.md) and mapped one-to-one to 14 settings. Ten started enabled. API, WooSync, MailPoet and GiveWP started disabled. Switching and restoring each registration changed its installed flag and returned it to its original state. The probe did not exercise every disabled endpoint.
- The fresh runtime exposed all 143 base literal keys plus `quotes_default_templates`, containing one installed template ID. The default content installer in `includes/ZeroBSCRM.DAL3.Helpers.php` lines 7640–7699 accounts for that key. Compare one-time setup and repeated setup under Q01 and H01. Template content stays with the reference.
- The six default contact statuses comprise Lead, Customer, Refused, Cancelled by Customer and the two business cancellation stages before and after a quote. Lead was the default. Easy access links were off. The portal hid status and email from edits. These settings still need separate client UI tests.
- The active WooSync module exposed all 14 expected option names in both storage modes. With the MailPoet and GiveWP bridges switched on but their service plugins absent, both bridge objects loaded. The MailPoet settings object was uninitialized. Its ten bundled default keys were compared separately. No external list, donation, checkout or payment effect was verified.

## H03, C01–C02, C05, C07 · roles and identity

On a fresh installation, the plugin’s contact permission functions returned the following for 12 separate synthetic WordPress users.

| Roles | View | Manage |
| --- | --- | --- |
| Administrator and CRM admin | Yes | Yes |
| CRM managers for contacts, quotes, invoices, transactions and mail | Yes | Yes |
| Editor, author, contributor, subscriber and CRM customer | No | No |

These checks exercised the role helpers. An endpoint can add restrictions. TanCRM uses explicit host grants and checks all four combinations, including the two missing from these default roles.

A second direct contact write with the same email and no identifier reused ID 1 and changed its first name. Assigning that address to a different existing ID returned false. Changing ID 1 to an unused address freed the original for ID 3. Two email-free inserts then created distinct IDs 4 and 5. Five records remained. This tests the contact data layer. It cannot establish how every form or import source behaves.

TanCRM deliberately refuses a duplicate manual create. It requires an existing unique verified source binding before linking activity. An email match alone goes to private review and grants no access or consent. Email-free people and configurable statuses remain required beyond the initial contact slice.

## W01, W04 and W05 · local WooSync

First activation logged a database query against the WooCommerce attributes table before it existed. The probe verified that the table was present after activation. An initial run that created an order on the very first request after enabling WooSync produced no automatic transaction. On a clean repeat, the 5.2 migration marker was present at the end of that first request, but the order status hook was absent. The next request registered it at priority 1. The constructor in `modules/woo-sync/includes/class-woo-sync.php` lines 138–155 initializes features before migrations. Include startup reconciliation in W01.

The repeat used one synthetic USD 60 order per policy in legacy post storage and again in High-Performance Order Storage (HPOS). Invoice generation defaults to off and was explicitly enabled. The Processing transition created a CRM transaction and associated invoice. Explicit resynchronization kept the transaction ID. The two recorded statuses below refer to that transaction and invoice. Paid is the reference invoice label, with no payment provider involved.

| Policy | Trash | Restore to Processing | Permanent deletion |
| --- | --- | --- | --- |
| Change status, the default | Deleted / Deleted | Processing / Paid on the original pair | Deleted / Deleted |
| Do nothing | Processing / Paid | Processing / Paid | Processing / Paid |
| Hard delete and log | Original pair absent | New transaction ID, original pair still absent | No transaction for this order |

All six normal order lifecycles completed. The hard-delete observations cover removal and recreation. The log contents still need separate verification. A simulated duplicate removal after permanent deletion returned normally for legacy storage. Under HPOS it raised a TypeError for change-status and hard-delete, and returned normally for do-nothing. The probe recorded that exception before requesting a resync by the missing order ID. The terminal states did not change. This forced callback is distinct from an ordinary WooCommerce delete and does not simulate an old payload with full data.

Keep TanCRM’s stronger replay, stale-event, history and reconciliation requirements. Independently test historical import, refunds, remote stores and recovery under [S3](../evidence/scenarios.md). The reference result cannot satisfy any TanCRM implementation, provider or release gate.

## Run limitations

An early harness lacked the WordPress installation helper. A later probe requested MailPoet settings without its dependency and stopped. The final run explicitly loaded the installer and separated declared defaults from active settings. Output is limited to selected option names, synthetic records and fixture observations. No external service plugins other than WooCommerce were installed. Paid extensions, remote stores, hosted identity, UI flows and provider behavior remain unverified.

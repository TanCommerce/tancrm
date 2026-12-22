# Independent scenario fixtures

All records are fictional. These are expected results for validation. Record observations separately by [stage](../data-model.md#evidence-stages). S1–S4 correspond to the four user stories. S5 supplies shared identity checks for S1 and S3.

## S1 · Relationships without commerce

On a fresh site give one manager read and write grants and an editor neither. Create A with two companies, the follow-up tag, one internal note and one task. Refresh the matching segment. Expect one A, both links, its history and the next action. Close the task before its deadline. Expect zero future reminders.

Submit an enquiry with A’s email and a different name, then replay the same submission twice. Without a verified link expect one pending enquiry, zero attachments to A and unchanged history, owner, fields and consent. A distinct submission with the same email adds exactly one more pending enquiry. A public response reveals no match. Run S5 for the verified and conflicting cases. Check the editor, an anonymous visitor, a client and another site’s user for disclosure through lookup, search, generic reads and exports.

## S2 · Quote, payment and client access

Give clients A and B one sent quote each. Verify each can access only their own quote and file. B cannot accept A’s quote. A’s two units at USD 45.00 plus USD 10.00 shipping and zero tax total USD 100.00. A accepts twice. Expect one acceptance, one issued invoice for USD 100.00 and no change to B’s quote.

Apply the same confirmed USD 60.00 receipt twice by external ID, then a USD 10.00 refund. Net receipts are 6,000 − 1,000 = 5,000 USD minor units. Outstanding is 10,000 − 5,000 = 5,000 (USD 50.00). A failed USD 30.00 payment and unrelated EUR 10.00 leave both figures unchanged. A failed email and explicit retry preserve one invoice and two send observations. Revoke A’s access and check the saved link.

## S3 · Migration, synchronization and restore

1. Snapshot an empty destination. In one page send five rows in order A, B, C, D and E, with distinct stable row IDs. A–D are new people with distinct source identities. E asserts B’s source identity but also presents a verified link to A. Link A and B to North, C to South and D to no company. Stop the worker after committing B, before C and before acknowledging the page. Expect two people, two company links and no pending item.
2. Restart from the last durable position, allowing redelivery of A and B. Finish the page, then import it again. Expect four created on the first complete traversal and four unchanged on replay. E remains one pending conflict in both counts. B’s fields and history stay intact. Expect three company links, two companies and no link for E.
3. Independently verify store bindings for A and C. Synchronize one page of two confirmed receipts in order, USD 60.00 for A and EUR 20.00 for C. Interrupt after A before page acknowledgement. Restart and replay the page. Expect exactly two receipts totaling USD 60.00 and EUR 20.00 separately. Deliver A’s USD 10.00 refund, repeat its event ID and then deliver the older order event. Expect one refund, net USD 50.00 and EUR 20.00. Run S5 independently for import and store conflicts.
4. In a separate copy, enable invoice creation for a test order and use the [default status-change policy](../inventory/settings.md). Verify a single transaction and its invoice. Trash the order, recover it with a newer event, then delete it. Expect both projections marked Deleted on trash, restored on valid recovery, then marked Deleted on deletion. Replay the deletion and a stale pre-deletion update. Expect no recreation, no second business effect and retained history. Never delete the contact. Compare alternate removal policies separately. The [reference comparison](../inventory/runtime-review.md) covers six lifecycle combinations. A delayed full update and TanCRM behavior need separate tests.
5. On the original destination disconnect, send a new event and verify no further sync. Confirm unchanged historical CRM reads and zero writes to checkout. Restore the empty snapshot. Reconcile zero imported contacts, companies, links, pending items, transactions, refunds and sync checkpoints. Confirm no residual balance in either currency.

## S4 · Claim review

Use synthetic evidence with an approved inventory and all [review conditions](../contracts/parity-review.md) met. For A04 give the reviewer a native subscriber workflow with verified success, withdrawal, replay and failure cases. With independent equivalence approval and no direct connector, the workflow qualifies. Direct MailPoet compatibility remains unverified. In a separate trial supply only a tested direct connector for a named version. It qualifies for that version.

Starting from the complete example, remove both qualifying paths for one bundled workflow, then separately remove the released package evidence and the independent inventory decision. Each omission blocks the claim by itself. A local tarball, disabled module or paid add-on cannot fill these gaps. Restoring the conditions makes the claim eligible for independent release review. Example evidence cannot approve a product.

## S5 · Incoming identity and replay

Run every row for each of **form submission (F02), import row (I02) and store event (W02)** against C07. Use two existing contacts A and B and one trusted, immutable [item key](../data-model.md#matching-incoming-activity) per case. Deliver once, retry once, restart and retry again. Inspect durable counts after each attempt.

| Evidence supplied | Activities attached to A | Pending for authorized review | Existing records |
| --- | --- | --- | --- |
| Current verified source binding to A alone, no conflict | 1 | 0 | One activity for A, no profile overwrite |
| Email alone matches A, even a unique source-verified email | 0 | 1 | No profile or history change |
| Binding points to A but other identity evidence points to B | 0 | 1 | Neither profile nor history changes |
| Ambiguous bindings, or revoked binding with a matching email | 0 | 1 | Neither profile nor history changes |

Run ambiguous and revoked variants separately. No case attaches activity to B or changes permissions, portal access or consent. Confirm only authorized reviewers can inspect pending items. Retry with a distinct item key to verify a second genuine item is retained. A binding at another site or source cannot establish this one. With only a local email match, expect the email-only row. Deny any direct cross-site read or mutation.

**Address reuse (002 SC-05).** With a verified binding, portal grant and recorded marketing choice on A, change A’s primary email and assign the old address to B, who has none of those rights. Verify that the binding, history, grant and choice remain with A alone. An email-only item for the reused address stays pending. A verified item for A without conflicting evidence still reaches A once. Check separately that B cannot view A’s records or receive authorization or consent from the reused email.

# Outcome evidence map

Product candidate [0c430bc040a5ccc6712dad0a8d9de76475d0315c](https://github.com/TanCommerce/tancrm/commit/0c430bc040a5ccc6712dad0a8d9de76475d0315c). See the [candidate verification](../candidates/0.1.0-verification-9.md) and [review worksheet](../reviews/0.1.0.md).

Each link identifies a relevant test or packed-consumer marker for a subcase. It does not establish the entire outcome. Browser tests exercise the built CMS host. Packed markers identify the operation or assertion to inspect in the consumer. The [hosted candidate check](https://github.com/TanCommerce/tancrm/actions/runs/51272251359) covers the selected candidate suite. The [native bundle consumer](../../scripts/consumer-native-bundles.mjs) exercises A03–A05. See [the retained-artifact verification](native-bundles.md).

The [released archive verification](released-0.1.0.md) covers the packed consumer subcases. Independent decisions and accepted native paths are recorded in the review worksheet. Direct service compatibility requires separate named-version evidence. Live provider delivery and production deployment remain unverified. An unmapped browser case is an explicit evidence gap.

## H01

- Workspace [creates a private lead and returns only contact fields to a permitted reader](../../packages/core/tests/contacts.test.ts)
- Host browser [installs Contacts beside the existing CMS content and public article](../../tests/browser/access.spec.ts)
- Packed consumer [tancrmCreateContact](../../scripts/consumer.mjs)

## H02

- Workspace [blocks each disabled workflow independently](../../packages/core/tests/feature-gating.test.ts)
- Host browser [toggles companies independently and restores the existing directory](../../tests/browser/feature-controls.spec.ts)
- Packed consumer [tancrmUpdateFeatureControls](../../scripts/consumer.mjs)

## H03

- Workspace [denies both saves with CMS write alone even when both CRM grants are current](../../packages/core/tests/contacts.test.ts)
- Host browser [protects direct access for ](../../tests/browser/access.spec.ts)
- Packed consumer [tancrmContactAccess](../../scripts/consumer.mjs)

## H04

- Workspace [applies site status defaults and preserves retired values on existing contacts](../../packages/core/tests/status-settings.test.ts)
- Host browser [changes contact defaults and restores them after the staff workflow](../../tests/browser/status-settings.spec.ts)
- Packed consumer [tancrmUpdateStatusSettings](../../scripts/consumer.mjs)

## H05

- Workspace [requires complete explicit ownership and restores a versioned upgrade safely](../../packages/core/tests/installation-migrations.test.ts)
- Host browser No mapped evidence
- Packed consumer [upgradeInput](../../scripts/consumer.mjs)

## H06

- Workspace [requires current CMS and CRM read access and reports unsafe webhooks without secrets](../../packages/core/tests/environment-checks.test.ts)
- Host browser [staff can inspect and repeat environment checks by keyboard](../../tests/browser/environment-checks.spec.ts)
- Packed consumer [tancrmCheckEnvironment](../../scripts/consumer-api.mjs)

## C01

- Workspace [creates a private lead and returns only contact fields to a permitted reader](../../packages/core/tests/contacts.test.ts)
- Host browser [a writer can cancel, correct invalid input and create one lead with the keyboard](../../tests/browser/create.spec.ts)
- Packed consumer [tancrmCreateContact](../../scripts/consumer.mjs)

## C02

- Workspace [keeps the original address and history when a tentative update rolls back](../../packages/core/tests/contacts.test.ts)
- Host browser [confirms deletion and permits a new contact with the former email](../../tests/browser/contact-deletion.spec.ts)
- Packed consumer [tancrmUpdateContact](../../scripts/consumer-identity.mjs)

## C03

- Workspace [matches email or name before paging and filters status without exposing more fields](../../packages/core/tests/contacts.test.ts)
- Host browser [finds contacts across pages and restores the filtered directory by keyboard](../../tests/browser/directory.spec.ts)
- Packed consumer [tancrmSearchContacts](../../scripts/consumer-api.mjs)

## C04

- Workspace [normalizes aliases, preserves omitted aliases and removes them explicitly](../../packages/core/tests/contact-aliases.test.ts)
- Host browser [edits and searches aliases without retaining a removed address](../../tests/browser/contact-aliases.spec.ts)
- Packed consumer [alias-secondary@consumer.example.test](../../scripts/consumer.mjs)

## C05

- Workspace [requires opt-in and keeps blank addresses distinct through edits and policy changes](../../packages/core/tests/email-free-contacts.test.ts)
- Host browser [creates and edits a named contact without an email when enabled](../../tests/browser/email-free-contacts.spec.ts)
- Packed consumer [firstNoEmail](../../scripts/consumer-api.mjs)

## C06

- Workspace [assigns, reassigns and clears ownership while preserving it on other edits](../../packages/core/tests/contact-ownership.test.ts)
- Host browser [assigns, reassigns and clears a private contact owner](../../tests/browser/contact-ownership.spec.ts)
- Packed consumer [tancrmSetContactOwner](../../scripts/consumer.mjs)

## C07

- Workspace [runs the linked, email-only, contradictory, ambiguous and revoked S5 cases for each source type](../../packages/core/tests/incoming-sources.test.ts)
- Host browser [composes private source adapters with staff review through the CMS API](../../tests/browser/incoming.spec.ts)
- Packed consumer [tancrmResolveIncoming](../../scripts/consumer-identity.mjs)

## C08

- Workspace [validates each descriptive field type using the configured constraints](../../packages/core/tests/custom-field-values.test.ts)
- Host browser [edits visible contact and address fields with private readback](../../tests/browser/custom-fields.spec.ts)
- Packed consumer [tancrmUpdateCustomFieldValues](../../scripts/consumer-workflows.mjs)

## C09

- Workspace [links one person to multiple companies, removes one pair and re-adds without changing the other](../../packages/core/tests/company-associations.test.ts)
- Host browser [links one company to a person and unlinks it while another company remains](../../tests/browser/companies.spec.ts)
- Packed consumer [tancrmAssociateCompany](../../scripts/consumer.mjs)

## C10

- Workspace [creates a private lead, returns a stable record, searches literally and updates by revision](../../packages/core/tests/companies.test.ts)
- Host browser [creates, searches and revision-edits a company by keyboard without storing private values](../../tests/browser/companies.spec.ts)
- Packed consumer [tancrmCompanyContacts](../../scripts/consumer.mjs)

## C11

- Workspace [preserves omitted address values, clears only explicit empties and rejects stale or private access](../../packages/core/tests/contact-addresses.test.ts)
- Host browser [partial address edits preserve omitted fields, clear explicitly and recover from stale access](../../tests/browser/contact-addresses.spec.ts)
- Packed consumer [tancrmUpdateContactAddressSettings](../../scripts/consumer.mjs)

## C12

- Workspace [revokes linked access atomically and isolates history when the address is reused](../../packages/core/tests/contact-deletion-history.test.ts)
- Host browser [confirms deletion and permits a new contact with the former email](../../tests/browser/contact-deletion.spec.ts)
- Packed consumer [tancrmDeleteContact](../../scripts/consumer.mjs)

## C13

- Workspace [previews, consolidates relationships and preserves source security history on replay](../../packages/core/tests/contact-merging.test.ts)
- Host browser [previews and confirms a contact merge](../../tests/browser/contact-merging.spec.ts)
- Packed consumer [tancrmConfirmContactMerge](../../scripts/consumer.mjs)

## C14

- Workspace [persists private preferences by staff and site with revision checks](../../packages/core/tests/contact-list-preferences.test.ts)
- Host browser [saves private columns and sorting across reloads](../../tests/browser/contact-list-preferences.spec.ts)
- Packed consumer [tancrmUpdateContactListPreferences](../../scripts/consumer.mjs)

## G01

- Workspace [keeps shared labels unique, site scoped and stable across rename and archive](../../packages/core/tests/contact-tags.test.ts)
- Host browser [creates, assigns, renames and archives shared contact tags](../../tests/browser/contact-tags.spec.ts)
- Packed consumer [tancrmSetContactTags](../../scripts/consumer.mjs)

## G02

- Workspace [keeps shared labels unique, site scoped and stable across rename and archive](../../packages/core/tests/contact-tags.test.ts)
- Host browser [creates, assigns, renames and archives shared contact tags](../../tests/browser/contact-tags.spec.ts)
- Packed consumer [tancrmSaveContactTag](../../scripts/consumer.mjs)

## G03

- Workspace [distinguishes missing contact dates and honors inclusive and exclusive boundaries](../../packages/core/tests/contact-segments.test.ts)
- Host browser [previews and saves a dynamic contact segment](../../tests/browser/contact-segments.spec.ts)
- Packed consumer [tancrmPreviewSegment](../../scripts/consumer.mjs)

## G04

- Workspace [refreshes a saved segment from current related records without publishing partial results](../../packages/core/tests/contact-segments.test.ts)
- Host browser [previews and saves a dynamic contact segment](../../tests/browser/contact-segments.spec.ts)
- Packed consumer [tancrmPreviewSavedSegment](../../scripts/consumer.mjs)

## G05

- Workspace [records private attributed notes once and orders them with incoming activity](../../packages/core/tests/contact-timeline.test.ts)
- Host browser [adds an internal note and safely retries an interrupted response](../../tests/browser/contact-timeline.spec.ts)
- Packed consumer [tancrmGetContactTimeline](../../scripts/consumer.mjs)

## G06

- Workspace [stores private files once and rejects mismatches, oversize and cross-site access](../../packages/core/tests/contact-attachments.test.ts)
- Host browser [uploads, retries and downloads a private attachment](../../tests/browser/contact-attachments.spec.ts)
- Packed consumer [tancrmGetContactAttachment](../../scripts/consumer.mjs)

## T01

- Workspace [schedules, assigns and completes with safe retries and revision guards](../../packages/core/tests/work-tasks.test.ts)
- Host browser [schedules, retries, edits and completes private work](../../tests/browser/work-tasks.spec.ts)
- Packed consumer [tancrmSaveWorkTask](../../scripts/consumer.mjs)

## T02

- Workspace [enforces target, assignment, site, time and local-day boundaries](../../packages/core/tests/work-tasks.test.ts)
- Host browser [schedules, retries, edits and completes private work](../../tests/browser/work-tasks.spec.ts)
- Packed consumer [tancrmListWorkTasks](../../scripts/consumer.mjs)

## T03

- Workspace [retries known failures and retains permanent failure without sending early](../../packages/core/tests/task-reminders.test.ts)
- Host browser [schedules a private reminder and displays its pending status](../../tests/browser/task-reminders.spec.ts)
- Packed consumer [processDueTaskReminders](../../scripts/consumer.mjs)

## F01

- Workspace [rejects disabled forms and stale staff edits](../../packages/core/tests/lead-forms.test.ts)
- Host browser [configures, places and reviews a lead form with safe submission retry](../../tests/browser/lead-forms.spec.ts)
- Packed consumer [tancrmSaveLeadForm](../../scripts/consumer.mjs)

## F02

- Workspace [accepts one private pending enquiry per submission and hides identity matches](../../packages/core/tests/lead-forms.test.ts)
- Host browser [mounted enquiry workflow filters spam and deduplicates](../../tests/browser/enquiry-workflow.spec.ts)
- Packed consumer [handleLeadFormRequest](../../scripts/consumer.mjs)

## F03

- Workspace [rejects spam, malformed, oversized, cross-origin and rate-limited requests without writes](../../packages/core/tests/lead-forms.test.ts)
- Host browser [mounted enquiry workflow filters spam and deduplicates](../../tests/browser/enquiry-workflow.spec.ts)
- Packed consumer [handleLeadFormRequest](../../scripts/consumer.mjs)

## E01

- Workspace [reconciles a lost provider response without duplicate delivery](../../packages/core/tests/contact-mail-delivery.test.ts)
- Host browser [queues private contact mail and recovers an interrupted scheduling response](../../tests/browser/contact-mail.spec.ts)
- Packed consumer [processContactMail](../../scripts/consumer.mjs)

## E02

- Workspace [rejects missing, unknown, malformed and nested placeholders and header injection](../../packages/core/tests/event-mail-templates.test.ts)
- Host browser [previews and saves a private template and queues its rendered snapshot](../../tests/browser/event-mail-templates.spec.ts)
- Packed consumer [tancrmScheduleTemplatedContactMail](../../scripts/consumer.mjs)

## E03

- Workspace [records verified opens separately from acceptance and safely handles replay](../../packages/core/tests/mail-open-observations.test.ts)
- Host browser [shows verified opens separately from provider acceptance](../../tests/browser/mail-open-observations.spec.ts)
- Packed consumer [recordVerifiedContactMailOpen](../../scripts/consumer.mjs)

## E04

- Workspace [blocks a scheduled marketing message after consent withdrawal and blocks suppression](../../packages/core/tests/contact-mail-delivery.test.ts)
- Host browser [records private mail suppression and clears it with evidence](../../tests/browser/contact-mail-suppression.spec.ts)
- Packed consumer [tancrmSetContactMailSuppression](../../scripts/consumer.mjs)

## E05

- Workspace [deduplicates exact event replays and rejects conflicting payloads](../../packages/core/tests/business-activity.test.ts)
- Host browser [shows status and task business events once in the private timeline after reload](../../tests/browser/business-activity.spec.ts)
- Packed consumer [businessTimeline](../../scripts/consumer.mjs)

## E06

- Workspace [refreshes a saved segment from current related records without publishing partial results](../../packages/core/tests/contact-segments.test.ts)
- Host browser [previews and saves a dynamic contact segment](../../tests/browser/contact-segments.spec.ts)
- Packed consumer [tancrmPreviewSavedSegment](../../scripts/consumer.mjs)

## Q01

- Workspace [initializes one example repeatedly without overwriting staff edits](../../packages/core/tests/proposal-templates.test.ts)
- Host browser [initializes and edits a private proposal example without duplicating it](../../tests/browser/proposal-templates.spec.ts)
- Packed consumer [tancrmInitializeProposalTemplate](../../scripts/consumer.mjs)

## Q02

- Workspace [issues once with a stable number and rejects stale or foreign issuance](../../packages/core/tests/proposal-issuance.test.ts)
- Host browser [issues a private proposal and queues its email](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmIssueProposal](../../scripts/consumer-workflows.mjs)

## Q03

- Workspace [accepts only a current issued proposal for an active verified grant once](../../packages/core/tests/proposal-issuance.test.ts)
- Host browser [issues one linked invoice after the client accepts a proposal](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [handleProposalAcceptance](../../scripts/consumer-workflows.mjs)

## B01

- Workspace [issues a numbered immutable invoice once and reconciles the calculated total](../../packages/core/tests/invoices.test.ts)
- Host browser [issues a numbered private invoice from server-calculated pricing](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmIssueInvoice](../../scripts/consumer-workflows.mjs)

## B02

- Workspace [reconciles fractional quantities, discounts, fees and shipping taxes](../../packages/core/tests/invoice-calculation.test.ts)
- Host browser [issues a numbered private invoice from server-calculated pricing](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmIssueInvoice](../../scripts/consumer-workflows.mjs)

## B03

- Workspace [allocates rounding remainders deterministically and preserves totals](../../packages/core/tests/invoice-calculation.test.ts)
- Host browser [issues a numbered private invoice from server-calculated pricing](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmIssueInvoice](../../scripts/consumer-workflows.mjs)

## B04

- Workspace [paginates long documents and requires a font for unsupported characters](../../packages/core/tests/private-documents.test.ts)
- Host browser [downloads an issued private proposal PDF and prints an invoice](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmGetContactStatement](../../scripts/consumer-workflows.mjs)

## B05

- Workspace [disables public generation by default and denies drafts and foreign sites](../../packages/core/tests/private-documents.test.ts)
- Host browser [downloads an issued private proposal PDF and prints an invoice](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmGetProposalPdf](../../scripts/consumer-workflows.mjs)

## R01

- Workspace [deduplicates receipts, counts only settlement and reconciles partial reversals](../../packages/core/tests/receipt-ledger.test.ts)
- Host browser [records a receipt and views the private statement](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmRecordReceipt](../../scripts/consumer-workflows.mjs)

## R02

- Workspace [retains fees after a full refund and prints separate currency statements](../../packages/core/tests/receipt-ledger.test.ts)
- Host browser [records a receipt and views the private statement](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmRecordReversal](../../scripts/consumer-workflows.mjs)

## R03

- Workspace [deduplicates receipts, counts only settlement and reconciles partial reversals](../../packages/core/tests/receipt-ledger.test.ts)
- Host browser [records a receipt and views the private statement](../../tests/browser/proposal-drafts.spec.ts)
- Packed consumer [tancrmChangeReceiptStatus](../../scripts/consumer-workflows.mjs)

## P01

- Workspace [requires a current verified grant and permits only safe profile fields](../../packages/core/tests/client-portal.test.ts)
- Host browser [uses a verified client grant for profile updates and revocation](../../tests/browser/client-portal.spec.ts)
- Packed consumer [tancrmCreatePortalGrant](../../scripts/consumer-workflows.mjs)

## P02

- Workspace [requires a current verified grant and permits only safe profile fields](../../packages/core/tests/client-portal.test.ts)
- Host browser [uses a verified client grant for profile updates and revocation](../../tests/browser/client-portal.spec.ts)
- Packed consumer [update-profile](../../scripts/consumer-workflows.mjs)

## P03

- Workspace [excludes drafts and foreign financial documents](../../packages/core/tests/client-portal.test.ts)
- Host browser [uses a verified client grant for profile updates and revocation](../../tests/browser/client-portal.spec.ts)
- Packed consumer [handleClientPortalRequest](../../scripts/consumer-workflows.mjs)

## P04

- Workspace [lists and accepts only the bound client's issued proposals and invoices](../../packages/core/tests/client-portal.test.ts)
- Host browser [uses a verified client grant for profile updates and revocation](../../tests/browser/client-portal.spec.ts)
- Packed consumer [handleClientPortalRequest](../../scripts/consumer-workflows.mjs)

## P05

- Workspace [revokes grants on policy, status and feature changes without resurrection](../../packages/core/tests/client-portal.test.ts)
- Host browser [uses a verified client grant for profile updates and revocation](../../tests/browser/client-portal.spec.ts)
- Packed consumer [tancrmUpdatePortalPolicy](../../scripts/consumer-workflows.mjs)

## D01

- Workspace [counts the active site cohort by valid creation dates](../../packages/core/tests/reports.test.ts)
- Host browser [staff can run private growth and value reports](../../tests/browser/reports.spec.ts)
- Packed consumer [tancrmGetGrowthReport](../../scripts/consumer-workflows.mjs)

## D02

- Workspace [reconciles settled receipts and reversals without mixing currencies or sites](../../packages/core/tests/reports.test.ts)
- Host browser [staff can run private growth and value reports](../../tests/browser/reports.spec.ts)
- Packed consumer [tancrmGetContactValueReport](../../scripts/consumer-workflows.mjs)

## I01

- Workspace [maps quoted multiline rows and reports invalid rows without partial identities](../../packages/core/tests/contact-csv.test.ts)
- Host browser [staff import, review and roll back a CSV source](../../tests/browser/csv-import.spec.ts)
- Packed consumer [tancrmPreflightCsv](../../scripts/consumer-portability.mjs)

## I02

- Workspace [keeps row replay keys separate from conflicting source identities](../../packages/core/tests/csv-source-identities.test.ts)
- Host browser [staff can map separate source identities and hold conflicting rows](../../tests/browser/csv-import.spec.ts)
- Packed consumer [tancrmResolveCsvRow](../../scripts/consumer-portability.mjs)

## I03

- Workspace [exports selected site fields and saved segment members without protected values](../../packages/core/tests/contact-csv.test.ts)
- Host browser [staff validate CSV and download a safe private export](../../tests/browser/contact-csv.spec.ts)
- Packed consumer [tancrmExportCsv](../../scripts/consumer-portability.mjs)

## I04

- Workspace [escapes CSV and neutralizes spreadsheet formulas in all selected cells](../../packages/core/tests/contact-csv.test.ts)
- Host browser [staff validate CSV and download a safe private export](../../tests/browser/contact-csv.spec.ts)
- Packed consumer [tancrmExportCsv](../../scripts/consumer-portability.mjs)

## I05

- Workspace [restores the empty host snapshot after an interrupted import and store activity](../../packages/core/tests/snapshot-restore.test.ts)
- Host browser [staff import, review and roll back a CSV source](../../tests/browser/csv-import.spec.ts)
- Packed consumer [tancrmRollbackCsvSource](../../scripts/consumer-portability.mjs)

## A01

- Workspace [enforces API feature, grants, site scope and create replay](../../packages/core/tests/crm-api.test.ts)
- Host browser [versioned API checks feature, grants and idempotency on the host](../../tests/browser/crm-api.spec.ts)
- Packed consumer [handleCrmApiRequest](../../scripts/consumer-api.mjs)

## A02

- Workspace [enforces API feature, grants, site scope and create replay](../../packages/core/tests/crm-api.test.ts)
- Host browser [versioned API checks feature, grants and idempotency on the host](../../tests/browser/crm-api.spec.ts)
- Packed consumer [tancrmSearchContacts](../../scripts/consumer-api.mjs)

## A03

- Workspace [captures one private enquiry, skips spam and respects the workflow switch](../../packages/core/tests/enquiry-workflow.test.ts)
- Host browser [mounted enquiry workflow filters spam and deduplicates](../../tests/browser/enquiry-workflow.spec.ts)
- Packed consumer [handleEnquiryWorkflowRequest](../../scripts/consumer-native-bundles.mjs)

## A04

- Workspace [reconciles address-bound consent without resurrecting withdrawals or reused addresses](../../packages/core/tests/subscribers.test.ts)
- Host browser [staff reconcile and export address-bound subscriber consent](../../tests/browser/subscribers.spec.ts)
- Packed consumer [tancrmExportSubscribers](../../scripts/consumer-native-bundles.mjs)

## A05

- Workspace [deduplicates donation events and preserves refund and site boundaries](../../packages/core/tests/donations.test.ts)
- Host browser [staff record and review private donation status](../../tests/browser/donations.spec.ts)
- Packed consumer [tancrmRecordDonation](../../scripts/consumer-native-bundles.mjs)

## W01

- Workspace [resumes pages, isolates identity conflicts and retains terminal order history](../../packages/core/tests/store-sync.test.ts)
- Host browser [mounted store sync verifies, binds, replays and disconnects](../../tests/browser/store-sync.spec.ts)
- Packed consumer [receivePage](../../scripts/consumer-store.mjs)

## W02

- Workspace [resumes pages, isolates identity conflicts and retains terminal order history](../../packages/core/tests/store-sync.test.ts)
- Host browser [mounted store sync verifies, binds, replays and disconnects](../../tests/browser/store-sync.spec.ts)
- Packed consumer [tancrmListStorePending](../../scripts/consumer-store.mjs)

## W03

- Workspace [maps enabled tags and fills only empty address fields on new versions](../../packages/core/tests/store-mappings.test.ts)
- Host browser [staff configure revisioned store mappings](../../tests/browser/store-sync.spec.ts)
- Packed consumer [tancrmSaveStoreMapping](../../scripts/consumer-store.mjs)

## W04

- Workspace [issues one validated invoice and follows the linked order lifecycle](../../packages/core/tests/store-invoices.test.ts)
- Host browser [staff see one linked invoice through store lifecycle changes](../../tests/browser/store-sync.spec.ts)
- Packed consumer [tancrmListInvoices](../../scripts/consumer-store.mjs)

## W05

- Workspace [reconciles verified captures and refunds once, separately by currency](../../packages/core/tests/store-settlement.test.ts)
- Host browser [staff see one linked invoice through store lifecycle changes](../../tests/browser/store-sync.spec.ts)
- Packed consumer [tancrmGetInvoiceLedger](../../scripts/consumer-store.mjs)

## W06

- Workspace [segments verified store customers and counts without including unmatched contacts](../../packages/core/tests/store-segments.test.ts)
- Host browser [previews and saves a verified store customer count](../../tests/browser/contact-segments.spec.ts)
- Packed consumer [tancrmPreviewSegment](../../scripts/consumer-store.mjs)

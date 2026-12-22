/**
 * Server-only TanCRM integrations for trusted host adapters.
 * Do not import this entry from browser code or the CMS definition.
 */
export {
  createIncomingSourceAdapter,
  recordVerifiedMarketingConsent,
  type IncomingSourceAdapter,
  type IncomingSourceAdapterOptions,
  type IncomingIdentityProofVerifier,
  type IncomingMarketingConsentVerifier,
  type IncomingSourceScope,
} from "./incoming-adapter.ts";
export type { IncomingEnvelope, IncomingReceipt } from "./incoming.ts";
export type { VerifiedIdentityProof, VerifiedMarketingConsent } from "./incoming-model.ts";
export {
  getCustomFieldConfiguration,
  saveCustomFieldConfiguration,
  validateCustomFieldValue,
} from "./custom-fields.ts";
export type {
  CustomFieldConfiguration,
  CustomFieldDefinition,
  CustomFieldObjectType,
  CustomFieldValue,
} from "./custom-field-model.ts";
export { exportPublicCmsContent } from "./public-transfer.ts";
export { bindLegacyContactToSite } from "./contacts.ts";

export {
  previewInstallationMigration,
  applyInstallationMigration,
  restoreInstallationMigration,
} from "./installation-migrations.ts";

export {
  processDueTaskReminders,
  reconcileTaskReminderDelivery,
  type TaskReminderProvider,
} from "./task-reminders.ts";

export {
  handleLeadFormRequest,
  handleEnquiryWorkflowRequest,
  type LeadFormHost,
} from "./lead-forms.ts";

export { getContactMailSuppression } from "./contact-mail-suppression.ts";

export {
  processContactMail,
  reconcileContactMailDelivery,
  type ContactMailProvider,
} from "./contact-mail.ts";

export {
  recordVerifiedContactMailOpen,
  type MailOpenScope,
  type MailOpenVerifier,
} from "./mail-open-observations.ts";

export { calculateInvoice, invoiceCalculationInput } from "./invoice-calculation.ts";

export { handleProposalAcceptance, type ProposalIdentityVerifier } from "./proposal-issuance.ts";

export { handleClientPortalRequest } from "./client-portal.ts";
export type { PortalIdentityVerifier } from "./portal-access.ts";

export { handleCrmApiRequest, type CrmApiHost, type CrmApiGrant } from "./crm-api.ts";

export { createStoreSyncAdapter, type StoreSyncAdapterOptions } from "./store-sync.ts";

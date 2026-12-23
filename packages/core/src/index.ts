import { recordDonation, listDonations, listDonationEvents } from "./donations.ts";
import { donationCollections, donationInput, donationListInput } from "./donation-model.ts";
import { storeMappingInput } from "./store-sync-model.ts";
import {
  getStoreMapping,
  saveStoreMapping,
  startStoreScan,
  createStoreConnection,
  disconnectStore,
  bindStoreIdentity,
  reviewStoreEvent,
  listStoreConnections,
  listStoreOrders,
  listStoreHistory,
  listStorePending,
  storeDataCollections,
} from "./store-sync.ts";
import { storeConnectionInput, storeBindingInput, storeReviewInput } from "./store-sync-model.ts";
import {
  subscriberDataCollections,
  subscriberQuery,
  subscriberExport,
  subscriberConsent,
  getSubscribers,
  exportSubscribers,
  recordSubscriberConsent,
} from "./subscribers.ts";
import {
  createCsvSource,
  listCsvSources,
  listCsvRows,
  importCsvBatch,
  csvBatchInput,
  resolveCsvRow,
  rollbackCsvSource,
  csvImportDataCollections,
} from "./csv-import.ts";
import { csvSourceInput } from "./csv-import-model.ts";
import { preflightInput, exportInput, preflightSiteCsv, exportContactCsv } from "./contact-csv.ts";
import { portalPolicyCollection, portalPolicyInput } from "./portal-policy-model.ts";
import { getPortalPolicy, updatePortalPolicy } from "./portal-policy.ts";
import {
  growthReportInput,
  valueReportInput,
  getGrowthReport,
  getContactValueReport,
} from "./reports.ts";
import { getProposalPdf } from "./private-documents.ts";
import {
  receiptCollection,
  reversalCollection,
  receiptInput,
  receiptStatusInput,
  reversalInput,
} from "./receipt-ledger-model.ts";
import {
  recordReceipt,
  changeReceiptStatus,
  recordReversal,
  getInvoiceLedger,
  getContactStatement,
} from "./receipt-ledger.ts";
import {
  invoiceCollection,
  invoiceIssueInput,
  invoiceSequenceCollection,
} from "./invoice-model.ts";
import { issueInvoice, getInvoice, listInvoices } from "./invoices.ts";
import { issueProposal, issueProposalInvoice } from "./proposal-issuance.ts";
import {
  proposalSequenceCollection,
  proposalCollection,
  proposalDraftInput,
} from "./proposal-draft-model.ts";
import {
  getProposalDraft,
  listProposalDrafts,
  previewProposalPricing,
  saveProposalDraft,
} from "./proposal-drafts.ts";
import { invoiceCalculationInput } from "./invoice-calculation.ts";
import { proposalTemplateCollection, proposalTemplateSave } from "./proposal-template-model.ts";
import {
  initializeProposalTemplate,
  listProposalTemplates,
  getProposalTemplate,
  saveProposalTemplate,
} from "./proposal-templates.ts";
import { listCompanyBusinessActivity } from "./companies.ts";
import { businessActivityCollection } from "./business-activity.ts";
import { mailOpenCollection } from "./mail-open-model.ts";
import {
  eventTemplateCollection,
  eventTemplatePreviewInput,
  eventTemplateSaveInput,
} from "./event-mail-template-model.ts";
import {
  listEventMailTemplates,
  previewEventMailTemplate,
  saveEventMailTemplate,
} from "./event-mail-templates.ts";
import { contactMailTemplateInput } from "./contact-mail-model.ts";
import { scheduleTemplatedContactMail } from "./contact-mail.ts";
import {
  contactMailCollection,
  contactMailInput,
  contactMailListInput,
} from "./contact-mail-model.ts";
import { scheduleContactMail, listContactMail } from "./contact-mail.ts";
import {
  marketingConsentCollection,
  opaqueReferenceSchema as mailReference,
} from "./incoming-model.ts";
import {
  suppressionCollection,
  suppressionGetInput,
  suppressionListInput,
  suppressionSetInput,
} from "./contact-mail-suppression-model.ts";
import {
  getContactMailSuppression,
  listContactMailSuppression,
  setContactMailSuppression,
} from "./contact-mail-suppression.ts";
import { leadFormCollection, leadFormInput } from "./lead-form-model.ts";
import { listLeadForms, nativeFormExists, saveLeadForm } from "./lead-forms.ts";
import {
  reminderListInput,
  reminderScheduleInput,
  taskReminderCollection,
} from "./task-reminder-model.ts";
import { listTaskReminders, scheduleTaskReminder } from "./task-reminders.ts";
import {
  taskCompleteInput,
  taskListInput,
  taskSaveInput,
  workTaskCollection,
} from "./work-task-model.ts";
import { completeWorkTask, listWorkTasks, saveWorkTask } from "./work-tasks.ts";
import { getStatusSettings, saveStatusSettings } from "./status-settings.ts";
import { statusSettingsCollection, statusSettingsInput } from "./status-model.ts";
import {
  assertFeatureEnabled,
  getFeatureControls,
  updateFeatureControls,
} from "./feature-controls.ts";
import { featureControlsCollection, featureControlsInput } from "./feature-controls-model.ts";
import {
  previewContactMerge,
  confirmContactMerge,
  getContactMergeReceipt,
} from "./contact-merging.ts";
import {
  contactMergeCollection,
  mergePairInput,
  confirmMergeInput,
  mergeReceiptInput,
} from "./contact-merge-model.ts";
import {
  getContactListPreferences,
  saveContactListPreferences,
} from "./contact-list-preferences.ts";
import {
  contactListPreferencesCollection,
  contactListPreferencesInput,
} from "./contact-list-model.ts";
import { setContactOwner, setContactOwnerInput } from "./contact-ownership.ts";
import { checkEnvironment } from "./environment-checks.ts";
import {
  activityCollection,
  incomingCollection,
  identityLinkCollection,
  portalGrantCollection,
} from "./incoming-model.ts";
import { contactNoteCollection, noteInput, timelineInput } from "./contact-timeline-model.ts";
import { createContactNote, getContactTimeline } from "./contact-timeline.ts";
import {
  attachmentBlobCollection,
  attachmentCollection,
  attachmentGetInput,
  attachmentInput,
  attachmentListInput,
} from "./contact-attachment-model.ts";
import {
  getContactAttachment,
  listContactAttachments,
  uploadContactAttachment,
} from "./contact-attachments.ts";
import {
  membershipInput,
  tagCollection,
  tagInput,
  tagMembershipCollection,
} from "./contact-tag-model.ts";
import { getContactTags, listTags, saveContactTag, setContactTags } from "./contact-tags.ts";
import { segmentPreviewInput, segmentSaveInput } from "./contact-segment-model.ts";
import {
  getSegment,
  listSegments,
  previewSegment,
  previewSavedSegment,
  saveSegment,
  segmentDataCollections,
} from "./contact-segments.ts";
import { deleteContact, deleteContactInput } from "./contact-deletion.ts";
import { CmsError, definePlugin, defineOp, getCmsConfig, hasPermission } from "@tanstack/cms-core";
import type { CmsOpContext } from "@tanstack/cms-core";
import { z } from "zod";
import { verifyIncomingIdentityProof } from "./incoming-adapter.ts";
import type { IncomingIdentityProofVerifier, IncomingSourceScope } from "./incoming-adapter.ts";
import {
  contactAddressSettingsCollection,
  contactCollection,
  tancrmDefinition,
} from "./definition.ts";
import {
  customFieldSettingsInput,
  customFieldChangesSchema,
  customFieldValueReadInput,
  customFieldValueUpdateInput,
  getCustomFieldValues,
  updateCustomFieldValues,
  updateCustomFieldSettingsInput,
  getCustomFieldConfiguration,
  saveCustomFieldConfiguration,
} from "./custom-fields.ts";
import {
  customFieldConfigurationCollection,
  customFieldValueCollection,
} from "./custom-field-model.ts";
import {
  contactAliases,
  contactFields,
  getContact,
  saveContact,
  searchInput,
  searchContacts,
} from "./contacts.ts";
import {
  getContactAddressSettings,
  saveContactAddressSettings,
  updateContactAddressSettingsInput,
} from "./contact-address-settings.ts";
import {
  createPortalGrant,
  createIdentityLink,
  getIncoming,
  listMarketingConsentEvents,
  listIncoming,
  listPortalGrants,
  recordMarketingConsent,
  resolveIncoming,
  revokeIdentityLink,
  revokePortalGrant,
} from "./incoming.ts";
import type { RecordMarketingConsentInput } from "./incoming.ts";
import {
  normalizedIdentifierSchema,
  opaqueReferenceSchema,
  sourceContextSchema,
} from "./incoming-model.ts";
import { companyAssociationCollection, companyCollection } from "./company-model.ts";
import {
  associateCompany,
  associateCompanyInput,
  companyContactsInput,
  companyCreateInput,
  companyGetInput,
  companySearchOperationInput,
  companyUpdateInput,
  contactCompaniesInput,
  getCompany,
  listCompanyContacts,
  listContactCompanies,
  removeCompany,
  removeCompanyInput,
  saveCompany,
  searchCompanies,
  unlinkCompany,
  unlinkCompanyInput,
} from "./companies.ts";

type Action = "read" | "write";
export interface TancrmOptions {
  /** Enable on-demand private proposal PDFs for authorized staff. Defaults to false. */
  enableDocumentPdf?: boolean;
  /** Optional licensed, embeddable font for private PDFs. */
  resolveDocumentPdfFont?: (context: {
    siteId: string;
    userId: string;
    request?: Request;
  }) => Uint8Array | undefined | Promise<Uint8Array | undefined>;

  /** Allow named contacts without a primary email. Defaults to false. */
  allowEmailFreeContacts?: boolean;
  /** Confirm each current site grant. Writes require both read and write. */
  authorize: (grant: { userId: string; action: Action }) => boolean | Promise<boolean>;
  /** Resolve the current site from trusted host request/session context. */
  resolveSiteId?: (context: {
    userId: string;
    request?: Request;
  }) => string | undefined | Promise<string | undefined>;
  /** Resolve current source state from the host's active connection registry. */
  resolveSourceState?: (
    scope: IncomingSourceScope,
  ) => "active" | "revoked" | undefined | Promise<"active" | "revoked" | undefined>;
  /** Resolve a staff-selected reference to a stable active host principal ID. */
  resolvePortalPrincipalId?: (context: {
    userId: string;
    siteId: string;
    contactId: string;
    principalRef: string;
    request?: Request;
  }) => string | undefined | Promise<string | undefined>;
  /** Resolve an active staff member assignable by this actor at the site. */
  resolveContactOwnerId?: (context: {
    userId: string;
    siteId: string;
    contactId: string;
    ownerRef: string;
    request?: Request;
  }) => string | undefined | Promise<string | undefined>;
  /** Resolve the configured mail transport for the current site and staff sender. */
  resolveContactMailTransport?: (context: {
    siteId: string;
    userId: string;
    kind: "transactional" | "marketing";
    purpose: string;
    request?: Request;
  }) => string | undefined | Promise<string | undefined>;
  /** Resolve an active staff assignee authorized for the task target at this site. */
  resolveTaskAssigneeId?: (context: {
    userId: string;
    siteId: string;
    target: { type: "contact" | "company"; id: string };
    assigneeRef: string;
    request?: Request;
  }) => string | undefined | Promise<string | undefined>;
  /** Verify stable source identity from the original staff request. */
  verifyIdentityProof?: IncomingIdentityProofVerifier;
}

export function tancrm(options: TancrmOptions) {
  async function canWrite(session: CmsOpContext["session"], userId: string) {
    return (
      hasPermission(session, "content.write") &&
      (await options.authorize({ userId, action: "write" })) === true
    );
  }

  async function staff(
    { actor, request, session }: CmsOpContext,
    action: Action,
    requiredCollections: ReadonlyArray<string> = [contactCollection.name],
  ) {
    const userId = session.user?.id;
    const allowed =
      getCmsConfig().auth?.getUser &&
      request &&
      (actor === "human" || actor === "api") &&
      session.isAuthenticated &&
      userId &&
      session.role &&
      hasPermission(session, "content.read") &&
      !session.agent &&
      !session.scope?.apiKeyId &&
      (!session.scope?.collections ||
        requiredCollections.every((name) => session.scope?.collections?.includes(name))) &&
      (await options?.authorize?.({ userId, action: "read" })) === true &&
      (action === "read" || (await canWrite(session, userId)));
    if (!allowed || !userId) {
      throw new CmsError("CRM staff access required.", "FORBIDDEN");
    }
    return userId;
  }

  async function staffSite(ctx: CmsOpContext, userId: string) {
    try {
      const siteId = await options.resolveSiteId?.({ userId, request: ctx.request });
      if (!siteId) {
        throw new Error("Missing site scope.");
      }
      return sourceContextSchema.parse({
        siteId,
        sourceId: "tancrm-staff",
        instanceId: "staff-review",
        state: "active",
      }).siteId;
    } catch {
      throw new CmsError("CRM staff access required.", "FORBIDDEN");
    }
  }

  async function optionalStaffSite(ctx: CmsOpContext, userId: string) {
    return options.resolveSiteId ? staffSite(ctx, userId) : undefined;
  }

  async function companySite(ctx: CmsOpContext, userId: string) {
    const site = await staffSite(ctx, userId);
    await assertFeatureEnabled(site, "b2bmode");
    return site;
  }

  async function sourceIsActive(scope: IncomingSourceScope) {
    if (scope.sourceId === "csv-import") {
      return false;
    }
    try {
      return (
        (await options.resolveSourceState?.({
          siteId: scope.siteId,
          sourceId: scope.sourceId,
          instanceId: scope.instanceId,
        })) === "active"
      );
    } catch {
      return false;
    }
  }

  const taskCollections = [
    workTaskCollection.name,
    contactCollection.name,
    companyCollection.name,
    contactMergeCollection.name,
    featureControlsCollection.name,
  ];
  const incomingListInput = z.strictObject({
    offset: z.int().min(0).max(1_000_000).default(0),
    limit: z.int().min(1).max(100).default(25),
  });
  const incomingReviewInput = z
    .strictObject({
      id: z.uuid(),
      action: z.enum(["link", "dismiss"]),
      contactId: z.uuid().optional(),
      reason: z.string().trim().max(512).optional(),
    })
    .superRefine((input, context) => {
      if (input.action === "link" && !input.contactId) {
        context.addIssue({ code: "custom", message: "Link decisions require a contact ID." });
      }
      if (input.action === "dismiss" && input.contactId) {
        context.addIssue({ code: "custom", message: "Dismiss decisions cannot name a contact." });
      }
    });
  const identityLinkInput = z.strictObject({
    sourceId: z.string().regex(/^[a-z][a-z0-9._-]{0,63}$/),
    instanceId: z.string().trim().min(1).max(128),
    contactId: z.uuid(),
  });
  const contactRecordsListInput = z.strictObject({
    contactId: z.uuid(),
    offset: z.int().min(0).max(1_000_000).default(0),
    limit: z.int().min(1).max(100).default(50),
  });
  const portalGrantInput = z.strictObject({
    contactId: z.uuid(),
    principalRef: opaqueReferenceSchema(128),
  });
  const marketingConsentInput = z.strictObject({
    contactId: z.uuid(),
    eventKey: opaqueReferenceSchema(128),
    purpose: normalizedIdentifierSchema,
    channel: normalizedIdentifierSchema,
    decision: z.enum(["granted", "declined", "withdrawn"]),
    occurredAt: z.iso.datetime({ offset: true }),
    evidenceRef: opaqueReferenceSchema(128),
    email: z.string().trim().toLowerCase().max(254).pipe(z.email()).optional(),
  });

  function customFieldsAvailable(ctx: CmsOpContext) {
    const scope = ctx.session.scope?.collections;
    return Boolean(
      options.resolveSiteId &&
      (!scope ||
        [customFieldConfigurationCollection.name, customFieldValueCollection.name].every((name) =>
          scope.includes(name),
        )),
    );
  }
  function collectionsAvailable(ctx: CmsOpContext, names: string[]) {
    const scope = ctx.session.scope?.collections;
    return Boolean(
      options.resolveSiteId && (!scope || names.every((name) => scope.includes(name))),
    );
  }

  const valueCollections = (type: string) => [
    customFieldConfigurationCollection.name,
    customFieldValueCollection.name,
    ...(type === "contact"
      ? [contactCollection.name]
      : type === "company"
        ? [companyCollection.name]
        : type === "quote"
          ? [proposalCollection.name, featureControlsCollection.name]
          : type === "invoice"
            ? [invoiceCollection.name, featureControlsCollection.name]
            : [receiptCollection.name, featureControlsCollection.name]),
  ];

  const mailCollections = [
    contactCollection.name,
    contactMergeCollection.name,
    suppressionCollection.name,
    marketingConsentCollection.name,
    contactMailCollection.name,
  ];
  const mailHistoryCollections = [...mailCollections, mailOpenCollection.name];
  const suppressionCollections = [
    contactCollection.name,
    contactMergeCollection.name,
    suppressionCollection.name,
  ];
  const mergeCollections = [
    contactCollection.name,
    contactMergeCollection.name,
    companyCollection.name,
    companyAssociationCollection.name,
    identityLinkCollection.name,
    portalGrantCollection.name,
    customFieldConfigurationCollection.name,
    customFieldValueCollection.name,
    tagCollection.name,
    tagMembershipCollection.name,
  ];
  const incomingReviewCollections = [
    contactCollection.name,
    incomingCollection.name,
    identityLinkCollection.name,
    activityCollection.name,
  ];
  const ops = [
    defineOp({
      name: "tancrmGetGrowthReport",
      method: "POST",
      access: "content.read",
      description: "Report active contact growth by recorded creation date.",
      input: growthReportInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [contactCollection.name]);
        return getGrowthReport(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmGetContactValueReport",
      method: "POST",
      access: "content.read",
      description: "Report contact value by currency from the private ledger.",
      input: valueReportInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          invoiceCollection.name,
          receiptCollection.name,
          reversalCollection.name,
        ]);
        return getContactValueReport(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmGetProposalPdf",
      method: "POST",
      access: "content.read",
      description: "Generate an authorized private issued proposal PDF.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const userId = await staff(ctx, "read", [contactCollection.name, proposalCollection.name]);
        const siteId = await staffSite(ctx, userId);
        return getProposalPdf(siteId, input.id, {
          enabled: options.enableDocumentPdf === true,
          resolveFont: () =>
            options.resolveDocumentPdfFont?.({ siteId, userId, request: ctx.request }),
        });
      },
    }),

    defineOp({
      name: "tancrmRecordReceipt",
      method: "POST",
      access: "content.write",
      description: "Record a private receipt against an invoice.",
      input: receiptInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          invoiceCollection.name,
          receiptCollection.name,
          reversalCollection.name,
          businessActivityCollection.name,
        ]);
        return recordReceipt(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmChangeReceiptStatus",
      method: "POST",
      access: "content.write",
      description: "Reconcile a pending receipt status.",
      input: receiptStatusInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          invoiceCollection.name,
          receiptCollection.name,
          reversalCollection.name,
          businessActivityCollection.name,
        ]);
        return changeReceiptStatus(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmRecordReversal",
      method: "POST",
      access: "content.write",
      description: "Record a bounded receipt reversal.",
      input: reversalInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          invoiceCollection.name,
          receiptCollection.name,
          reversalCollection.name,
          businessActivityCollection.name,
        ]);
        return recordReversal(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmGetInvoiceLedger",
      method: "POST",
      access: "content.read",
      description: "Read a private invoice ledger and balance.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          invoiceCollection.name,
          receiptCollection.name,
          reversalCollection.name,
        ]);
        return getInvoiceLedger(await staffSite(ctx, user), input.id);
      },
    }),
    defineOp({
      name: "tancrmGetContactStatement",
      method: "POST",
      access: "content.read",
      description: "Read a private contact statement by currency.",
      input: z.strictObject({ contactId: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          invoiceCollection.name,
          receiptCollection.name,
          reversalCollection.name,
        ]);
        return getContactStatement(await staffSite(ctx, user), input.contactId);
      },
    }),
    defineOp({
      name: "tancrmIssueInvoice",
      method: "POST",
      access: "content.write",
      description: "Issue a private numbered invoice with server-calculated totals.",
      input: invoiceIssueInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          invoiceCollection.name,
          invoiceSequenceCollection.name,
          businessActivityCollection.name,
        ]);
        return issueInvoice(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListInvoices",
      method: "POST",
      access: "content.read",
      description: "List private invoices for a contact.",
      input: z.strictObject({
        contactId: z.uuid(),
        offset: z.int().min(0).max(1_000_000).default(0),
        limit: z.int().min(1).max(100).default(25),
      }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [contactCollection.name, invoiceCollection.name]);
        return listInvoices(await staffSite(ctx, user), input.contactId, input);
      },
    }),
    defineOp({
      name: "tancrmGetInvoice",
      method: "POST",
      access: "content.read",
      description: "Read a private invoice.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [contactCollection.name, invoiceCollection.name]);
        return getInvoice(await staffSite(ctx, user), input.id);
      },
    }),
    defineOp({
      name: "tancrmIssueProposalInvoice",
      method: "POST",
      access: "content.write",
      description: "Issue one private invoice from an accepted proposal.",
      input: z.strictObject({ id: z.uuid(), revision: z.int().positive() }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          proposalCollection.name,
          invoiceCollection.name,
          invoiceSequenceCollection.name,
          businessActivityCollection.name,
        ]);
        return issueProposalInvoice(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmIssueProposal",
      method: "POST",
      access: "content.write",
      description: "Issue a private proposal and queue its email.",
      input: z.strictObject({ id: z.uuid(), revision: z.int().positive() }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          ...mailCollections,
          eventTemplateCollection.name,
          mailOpenCollection.name,
          proposalCollection.name,
          proposalSequenceCollection.name,
          businessActivityCollection.name,
        ]);
        const site = await staffSite(ctx, user);
        let transport: string;
        try {
          transport = mailReference(128).parse(
            await options.resolveContactMailTransport?.({
              siteId: site,
              userId: user,
              kind: "transactional",
              purpose: "quote-sent",
              request: ctx.request,
            }),
          );
        } catch {
          throw new CmsError("Contact mail transport is not configured.", "NOT_CONFIGURED");
        }
        return issueProposal(site, user, transport, input);
      },
    }),
    defineOp({
      name: "tancrmListProposalDrafts",
      method: "POST",
      access: "content.read",
      description: "List private proposal drafts for one contact.",
      input: z.strictObject({
        contactId: z.uuid(),
        offset: z.int().min(0).max(1_000_000).default(0),
        limit: z.int().min(1).max(100).default(25),
      }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [contactCollection.name, proposalCollection.name]);
        return listProposalDrafts(await staffSite(ctx, user), input.contactId, input);
      },
    }),
    defineOp({
      name: "tancrmGetProposalDraft",
      method: "POST",
      access: "content.read",
      description: "Read a private proposal draft.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [contactCollection.name, proposalCollection.name]);
        return getProposalDraft(await staffSite(ctx, user), input.id);
      },
    }),
    defineOp({
      name: "tancrmPreviewProposalPricing",
      method: "POST",
      access: "content.read",
      description: "Calculate a tax-exclusive proposal preview.",
      input: invoiceCalculationInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [proposalCollection.name]);
        await assertFeatureEnabled(await staffSite(ctx, user), "quotebuilder");
        return previewProposalPricing(input);
      },
    }),
    defineOp({
      name: "tancrmSaveProposalDraft",
      method: "POST",
      access: "content.write",
      description: "Save a private proposal draft at the observed revision.",
      input: proposalDraftInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          proposalCollection.name,
          ...("key" in input && input.template ? [proposalTemplateCollection.name] : []),
        ]);
        return saveProposalDraft(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListLeadForms",
      method: "POST",
      access: "content.read",
      description: "List private lead form configurations.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", [
          leadFormCollection.name,
          featureControlsCollection.name,
        ]);
        return listLeadForms(await staffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmSaveLeadForm",
      method: "POST",
      access: "content.write",
      description: "Save a private lead form configuration.",
      input: leadFormInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          leadFormCollection.name,
          featureControlsCollection.name,
        ]);
        return saveLeadForm(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListTaskReminders",
      method: "POST",
      access: "content.read",
      description: "List private task reminder status.",
      input: reminderListInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [...taskCollections, taskReminderCollection.name]);
        return listTaskReminders(await staffSite(ctx, user), input.taskId);
      },
    }),
    defineOp({
      name: "tancrmScheduleTaskReminder",
      method: "POST",
      access: "content.write",
      description: "Schedule one reminder for an assigned task revision.",
      input: reminderScheduleInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [...taskCollections, taskReminderCollection.name]);
        return scheduleTaskReminder(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListWorkTasks",
      method: "POST",
      access: "content.read",
      description: "List private work tasks in a time window.",
      input: taskListInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", taskCollections);
        return listWorkTasks(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmSaveWorkTask",
      method: "POST",
      access: "content.write",
      description: "Schedule or revise a private work task.",
      input: taskSaveInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", taskCollections);
        const siteId = await staffSite(ctx, user);
        return saveWorkTask(siteId, user, input, async (assigneeRef, target) =>
          options.resolveTaskAssigneeId?.({
            userId: user,
            siteId,
            target,
            assigneeRef,
            request: ctx.request,
          }),
        );
      },
    }),
    defineOp({
      name: "tancrmCompleteWorkTask",
      method: "POST",
      access: "content.write",
      description: "Complete a private work task at the observed revision.",
      input: taskCompleteInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", taskCollections);
        return completeWorkTask(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListContactAttachments",
      method: "POST",
      access: "content.read",
      description: "List private contact attachment metadata.",
      input: attachmentListInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          contactMergeCollection.name,
          attachmentCollection.name,
        ]);
        return listContactAttachments(
          await staffSite(ctx, user),
          input.contactId,
          input.offset,
          input.limit,
        );
      },
    }),
    defineOp({
      name: "tancrmGetContactAttachment",
      method: "POST",
      access: "content.read",
      description: "Download a private contact attachment.",
      input: attachmentGetInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          contactMergeCollection.name,
          attachmentCollection.name,
          attachmentBlobCollection.name,
        ]);
        return getContactAttachment(await staffSite(ctx, user), input.contactId, input.id);
      },
    }),
    defineOp({
      name: "tancrmUploadContactAttachment",
      method: "POST",
      access: "content.write",
      description: "Upload a validated private contact attachment.",
      input: attachmentInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          attachmentCollection.name,
          attachmentBlobCollection.name,
        ]);
        return uploadContactAttachment(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmPreviewSegment",
      method: "POST",
      access: "content.read",
      description: "Preview current contact membership for a segment definition.",
      input: segmentPreviewInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", segmentDataCollections);
        return previewSegment(await staffSite(ctx, user), input.definition, input);
      },
    }),
    defineOp({
      name: "tancrmPreviewSavedSegment",
      method: "POST",
      access: "content.read",
      description: "Evaluate a saved segment against current private records.",
      input: z.strictObject({
        id: z.uuid(),
        offset: z.int().min(0).max(1_000_000).default(0),
        limit: z.int().min(1).max(100).default(25),
      }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", segmentDataCollections);
        return previewSavedSegment(await staffSite(ctx, user), input.id, input);
      },
    }),
    defineOp({
      name: "tancrmGetStoreMapping",
      method: "POST",
      access: "content.read",
      description: "Read the current store mapping settings.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", storeDataCollections);
        return getStoreMapping(await staffSite(ctx, user), input.id);
      },
    }),
    defineOp({
      name: "tancrmSaveStoreMapping",
      method: "POST",
      access: "content.read",
      description: "Update revisioned store mapping settings.",
      input: z.strictObject({ id: z.uuid(), mapping: storeMappingInput }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", storeDataCollections);
        return saveStoreMapping(await staffSite(ctx, user), user, input.id, input.mapping);
      },
    }),
    defineOp({
      name: "tancrmStartStoreScan",
      method: "POST",
      access: "content.read",
      description: "Start a fresh store reconciliation after a completed scan.",
      input: z.strictObject({ id: z.uuid(), scanId: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", storeDataCollections);
        return startStoreScan(await staffSite(ctx, user), user, input.id, input.scanId);
      },
    }),
    defineOp({
      name: "tancrmCreateStoreConnection",
      method: "POST",
      access: "content.read",
      description: "Register a private store connection.",
      input: storeConnectionInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", storeDataCollections);
        return createStoreConnection(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListStoreConnections",
      method: "POST",
      access: "content.read",
      description: "List private store connections.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", storeDataCollections);
        return listStoreConnections(await staffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmDisconnectStore",
      method: "POST",
      access: "content.read",
      description: "Disconnect a store and retain its history.",
      input: z.strictObject({ id: z.uuid(), confirm: z.literal(true) }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", storeDataCollections);
        return disconnectStore(await staffSite(ctx, user), user, input.id);
      },
    }),
    defineOp({
      name: "tancrmBindStoreIdentity",
      method: "POST",
      access: "content.read",
      description: "Attest a store identity link.",
      input: storeBindingInput.extend({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", storeDataCollections);
        return bindStoreIdentity(
          await staffSite(ctx, user),
          user,
          input.id,
          storeBindingInput.parse({
            subject: input.subject,
            contactId: input.contactId,
            evidence: input.evidence,
            attest: input.attest,
          }),
        );
      },
    }),
    defineOp({
      name: "tancrmListStoreHistory",
      method: "POST",
      access: "content.read",
      description: "Read applied store order history and refund changes.",
      input: z.strictObject({ id: z.uuid(), orderId: mailReference(128) }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", storeDataCollections);
        return listStoreHistory(await staffSite(ctx, user), input.id, input.orderId);
      },
    }),
    defineOp({
      name: "tancrmListStoreOrders",
      method: "POST",
      access: "content.read",
      description: "Read private store order projections.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", storeDataCollections);
        return listStoreOrders(await staffSite(ctx, user), input.id);
      },
    }),
    defineOp({
      name: "tancrmListStorePending",
      method: "POST",
      access: "content.read",
      description: "Read pending store events.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", storeDataCollections);
        return listStorePending(await staffSite(ctx, user), input.id);
      },
    }),
    defineOp({
      name: "tancrmReviewStoreEvent",
      method: "POST",
      access: "content.read",
      description: "Resolve a reviewed store event.",
      input: storeReviewInput.extend({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", storeDataCollections);
        return reviewStoreEvent(
          await staffSite(ctx, user),
          user,
          input.id,
          storeReviewInput.parse({
            eventId: input.eventId,
            contactId: input.contactId,
            evidence: input.evidence,
            attest: input.attest,
          }),
        );
      },
    }),
    defineOp({
      name: "tancrmCreateCsvSource",
      method: "POST",
      access: "content.read",
      description: "Register an attested CSV migration source.",
      input: csvSourceInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", csvImportDataCollections);
        return createCsvSource(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListCsvSources",
      method: "POST",
      access: "content.read",
      description: "List private CSV migration sources.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", csvImportDataCollections);
        return listCsvSources(await staffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmImportCsvBatch",
      method: "POST",
      access: "content.read",
      description: "Import a resumable batch of attested CSV rows.",
      input: csvBatchInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", csvImportDataCollections);
        return importCsvBatch(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListCsvRows",
      method: "POST",
      access: "content.read",
      description: "List pending CSV source rows.",
      input: z.strictObject({ sourceId: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", csvImportDataCollections);
        return listCsvRows(await staffSite(ctx, user), input.sourceId);
      },
    }),
    defineOp({
      name: "tancrmResolveCsvRow",
      method: "POST",
      access: "content.read",
      description: "Bind a reviewed CSV source identity to a contact.",
      input: z.strictObject({
        sourceId: z.uuid(),
        rowId: z.uuid(),
        contactId: z.uuid(),
        attest: z.literal(true),
      }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", csvImportDataCollections);
        return resolveCsvRow(
          await staffSite(ctx, user),
          user,
          input.sourceId,
          input.rowId,
          input.contactId,
        );
      },
    }),
    defineOp({
      name: "tancrmRollbackCsvSource",
      method: "POST",
      access: "content.read",
      description: "Disable a CSV source and revoke its identity links.",
      input: z.strictObject({ sourceId: z.uuid(), confirm: z.literal(true) }),
      async run(input, ctx) {
        const user = await staff(ctx, "write", csvImportDataCollections);
        return rollbackCsvSource(await staffSite(ctx, user), user, input.sourceId);
      },
    }),
    defineOp({
      name: "tancrmGetSubscribers",
      method: "POST",
      access: "content.read",
      description: "List eligible private subscribers.",
      input: subscriberQuery,
      async run(input, ctx) {
        const user = await staff(ctx, "read", subscriberDataCollections);
        return getSubscribers(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmExportSubscribers",
      method: "POST",
      access: "content.read",
      description: "Export eligible subscriber segment rows.",
      input: subscriberExport,
      async run(input, ctx) {
        const user = await staff(ctx, "read", subscriberDataCollections);
        return exportSubscribers(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmRecordSubscriberConsent",
      method: "POST",
      access: "content.read",
      description: "Record evidence-backed subscriber consent.",
      input: subscriberConsent,
      async run(input, ctx) {
        const user = await staff(ctx, "write", subscriberDataCollections);
        return recordSubscriberConsent(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmRecordDonation",
      method: "POST",
      access: "content.read",
      description: "Record a private donor status event.",
      input: donationInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          featureControlsCollection.name,
          ...donationCollections.map((c) => c.name),
        ]);
        return recordDonation(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListDonations",
      method: "POST",
      access: "content.read",
      description: "List private donor records.",
      input: donationListInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          featureControlsCollection.name,
          ...donationCollections.map((c) => c.name),
        ]);
        return listDonations(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmListDonationEvents",
      method: "POST",
      access: "content.read",
      description: "Read donation status history.",
      input: z.strictObject({ donationId: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          featureControlsCollection.name,
          ...donationCollections.map((c) => c.name),
        ]);
        return listDonationEvents(await staffSite(ctx, user), input.donationId);
      },
    }),
    defineOp({
      name: "tancrmPreflightCsv",
      method: "POST",
      access: "content.read",
      description: "Validate mapped contact CSV rows without writing contacts.",
      input: preflightInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          statusSettingsCollection.name,
        ]);
        return preflightSiteCsv(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmExportCsv",
      method: "POST",
      access: "content.read",
      description: "Export selected private contact fields as spreadsheet-safe CSV.",
      input: exportInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", segmentDataCollections);
        return exportContactCsv(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmListSegments",
      method: "POST",
      access: "content.read",
      description: "List private saved contact segments.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", segmentDataCollections);
        return listSegments(await staffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmGetSegment",
      method: "POST",
      access: "content.read",
      description: "Read a private saved contact segment.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", segmentDataCollections);
        return getSegment(await staffSite(ctx, user), input.id);
      },
    }),
    defineOp({
      name: "tancrmSaveSegment",
      method: "POST",
      access: "content.write",
      description: "Save a private contact segment at the observed revision.",
      input: segmentSaveInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", segmentDataCollections);
        return saveSegment(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmGetContactTimeline",
      method: "POST",
      access: "content.read",
      description: "Read private contact notes and attributed activity.",
      input: timelineInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          contactNoteCollection.name,
          businessActivityCollection.name,
          activityCollection.name,
          contactMergeCollection.name,
        ]);
        return getContactTimeline(await staffSite(ctx, user), input);
      },
    }),
    defineOp({
      name: "tancrmCreateContactNote",
      method: "POST",
      access: "content.write",
      description: "Create an internal contact note with an idempotency key.",
      input: noteInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          contactNoteCollection.name,
        ]);
        return createContactNote(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListTags",
      method: "POST",
      access: "content.read",
      description: "List the current site's private contact tags.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", [tagCollection.name]);
        return listTags(await staffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmSaveContactTag",
      method: "POST",
      access: "content.write",
      description: "Create, rename or archive a shared contact tag.",
      input: tagInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [tagCollection.name]);
        return saveContactTag(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmGetContactTags",
      method: "POST",
      access: "content.read",
      description: "Read active tags for a private contact.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          contactCollection.name,
          tagCollection.name,
          tagMembershipCollection.name,
        ]);
        return getContactTags(await staffSite(ctx, user), input.id);
      },
    }),
    defineOp({
      name: "tancrmSetContactTags",
      method: "POST",
      access: "content.write",
      description: "Replace a private contact's tag memberships at the observed revision.",
      input: membershipInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          tagCollection.name,
          tagMembershipCollection.name,
        ]);
        return setContactTags(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmGetStatusSettings",
      method: "POST",
      access: "content.read",
      description: "Read the current site's contact status settings.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", [statusSettingsCollection.name]);
        return getStatusSettings(await staffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmUpdateStatusSettings",
      method: "POST",
      access: "content.write",
      description: "Update contact status settings at the observed revision.",
      input: statusSettingsInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [statusSettingsCollection.name]);
        return saveStatusSettings(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmGetPortalPolicy",
      method: "POST",
      access: "content.read",
      description: "Read the site portal status policy.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const actor = await staff(ctx, "read", [portalPolicyCollection.name]);
        return getPortalPolicy(await staffSite(ctx, actor));
      },
    }),
    defineOp({
      name: "tancrmUpdatePortalPolicy",
      method: "POST",
      access: "content.write",
      description: "Update portal status access and revoke disallowed grants.",
      input: portalPolicyInput,
      async run(input, ctx) {
        const actor = await staff(ctx, "write", [
          portalPolicyCollection.name,
          portalGrantCollection.name,
          contactCollection.name,
        ]);
        return updatePortalPolicy(await staffSite(ctx, actor), actor, input);
      },
    }),
    defineOp({
      name: "tancrmGetFeatureControls",
      method: "POST",
      access: "content.read",
      description: "Read the current site's bundled feature controls.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const actor = await staff(ctx, "read", [featureControlsCollection.name]);
        return getFeatureControls(await staffSite(ctx, actor));
      },
    }),
    defineOp({
      name: "tancrmUpdateFeatureControls",
      method: "POST",
      access: "content.write",
      description: "Change one available site feature at the observed revision.",
      input: featureControlsInput,
      async run(input, ctx) {
        const actor = await staff(ctx, "write", [
          featureControlsCollection.name,
          ...(input.key === "portal" ? [portalGrantCollection.name] : []),
        ]);
        return updateFeatureControls(await staffSite(ctx, actor), actor, input);
      },
    }),
    defineOp({
      name: "tancrmPreviewContactMerge",
      method: "POST",
      access: "content.write",
      description: "Preview a private contact merge.",
      input: mergePairInput,
      async run(input, ctx) {
        const actor = await staff(ctx, "write", mergeCollections);
        return previewContactMerge(await staffSite(ctx, actor), input);
      },
    }),
    defineOp({
      name: "tancrmConfirmContactMerge",
      method: "POST",
      access: "content.write",
      description: "Confirm a revision-checked contact merge.",
      input: confirmMergeInput,
      async run(input, ctx) {
        const actor = await staff(ctx, "write", mergeCollections);
        return confirmContactMerge(await staffSite(ctx, actor), actor, input);
      },
    }),
    defineOp({
      name: "tancrmGetContactMergeReceipt",
      method: "POST",
      access: "content.read",
      description: "Read a private contact merge receipt.",
      input: mergeReceiptInput,
      async run(input, ctx) {
        const actor = await staff(ctx, "read", [
          contactCollection.name,
          contactMergeCollection.name,
        ]);
        return getContactMergeReceipt(await staffSite(ctx, actor), input.secondaryId);
      },
    }),
    defineOp({
      name: "tancrmGetContactListPreferences",
      method: "POST",
      access: "content.read",
      description: "Read the current staff member's contact directory preferences.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", [contactListPreferencesCollection.name]);
        return getContactListPreferences(await staffSite(ctx, user), user);
      },
    }),
    defineOp({
      name: "tancrmUpdateContactListPreferences",
      method: "POST",
      access: "content.write",
      description: "Save private contact directory preferences at the observed revision.",
      input: contactListPreferencesInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [contactListPreferencesCollection.name]);
        return saveContactListPreferences(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmSetContactOwner",
      method: "POST",
      access: "content.write",
      description: "Assign or clear an eligible staff owner at the observed contact revision.",
      input: setContactOwnerInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write");
        const siteId = await staffSite(ctx, userId);
        const resolver = options.resolveContactOwnerId;
        if (!resolver) {
          throw new CmsError("Staff owner assignment is unavailable.", "FORBIDDEN");
        }
        return setContactOwner(siteId, userId, input, async (ownerRef) =>
          resolver({ userId, siteId, contactId: input.id, ownerRef, request: ctx.request }),
        );
      },
    }),
    defineOp({
      name: "tancrmCheckEnvironment",
      method: "POST",
      access: "content.read",
      description: "Inspect private CRM host readiness without returning configuration values.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read");
        let siteReady = false;
        try {
          await staffSite(ctx, user);
          siteReady = true;
        } catch {
          // A missing or failing host resolver is reported as a fixed remedy.
        }
        return checkEnvironment(siteReady);
      },
    }),
    defineOp({
      name: "tancrmDeleteContact",
      method: "POST",
      access: "content.write",
      description: "Delete a private contact and revoke linked access at the observed revision.",
      input: deleteContactInput,
      async run(input, ctx) {
        const actor = await staff(ctx, "write", [
          contactCollection.name,
          companyAssociationCollection.name,
          identityLinkCollection.name,
          portalGrantCollection.name,
        ]);
        return deleteContact(await staffSite(ctx, actor), actor, input);
      },
    }),
    defineOp({
      name: "tancrmGetCustomFieldValues",
      method: "POST",
      access: "content.read",
      description: "Read private CRM field values for a record.",
      input: customFieldValueReadInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", valueCollections(input.ownerType));
        return getCustomFieldValues(
          await (input.ownerType === "company" ? companySite(ctx, user) : staffSite(ctx, user)),
          input,
        );
      },
    }),
    defineOp({
      name: "tancrmUpdateCustomFieldValues",
      method: "POST",
      access: "content.write",
      description: "Save private CRM field values at the observed revisions.",
      input: customFieldValueUpdateInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", valueCollections(input.ownerType));
        return updateCustomFieldValues(
          await (input.ownerType === "company" ? companySite(ctx, user) : staffSite(ctx, user)),
          user,
          input,
        );
      },
    }),
    defineOp({
      name: "tancrmCustomFieldAccess",
      method: "POST",
      access: "content.read",
      description: "Check access to private CRM field settings.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", [customFieldConfigurationCollection.name]);
        const controls = options.resolveSiteId
          ? await getFeatureControls(await staffSite(ctx, user))
          : undefined;
        return {
          ...(controls && !controls.features.find((feature) => feature.key === "b2bmode")?.enabled
            ? { companiesDisabled: true }
            : {}),
          canWrite:
            (await canWrite(ctx.session, user)) &&
            (!ctx.session.scope?.collections ||
              ctx.session.scope.collections.includes(customFieldValueCollection.name)),
        };
      },
    }),
    defineOp({
      name: "tancrmGetCustomFieldSettings",
      method: "POST",
      access: "content.read",
      description: "Read private CRM field settings for this site.",
      input: customFieldSettingsInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read", [customFieldConfigurationCollection.name]);
        return getCustomFieldConfiguration(
          await (input.objectType === "company" ? companySite(ctx, user) : staffSite(ctx, user)),
          input.objectType,
        );
      },
    }),
    defineOp({
      name: "tancrmUpdateCustomFieldSettings",
      method: "POST",
      access: "content.write",
      description: "Update private CRM field settings at the observed revision.",
      input: updateCustomFieldSettingsInput,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [
          customFieldConfigurationCollection.name,
          customFieldValueCollection.name,
        ]);
        return saveCustomFieldConfiguration(
          await (input.objectType === "company" ? companySite(ctx, user) : staffSite(ctx, user)),
          user,
          input,
        );
      },
    }),
    defineOp({
      name: "tancrmGetContactAddressSettings",
      method: "POST",
      access: "content.read",
      description: "Read private CRM contact address settings for this site.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        await staff(ctx, "read", [contactAddressSettingsCollection.name]);
        return getContactAddressSettings();
      },
    }),
    defineOp({
      name: "tancrmUpdateContactAddressSettings",
      method: "POST",
      access: "content.write",
      description: "Update private CRM contact address settings at the observed revision.",
      input: updateContactAddressSettingsInput,
      async run(input, ctx) {
        const actor = await staff(ctx, "write", [contactAddressSettingsCollection.name]);
        return saveContactAddressSettings(input, actor);
      },
    }),
    defineOp({
      name: "tancrmCompanyAccess",
      method: "POST",
      access: "content.read",
      description: "Check whether the current CRM reader can also save company records.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const userId = await staff(ctx, "read", [companyCollection.name]);
        const site = await companySite(ctx, userId);
        const controls = await getFeatureControls(site);
        const writable = await canWrite(ctx.session, userId);
        return {
          canWrite: writable,
          customFieldsAvailable: customFieldsAvailable(ctx),
          ...(collectionsAvailable(ctx, [companyCollection.name, businessActivityCollection.name])
            ? { companyBusinessActivityAvailable: true }
            : {}),
          ...(controls?.features.find((f) => f.key === "cal")?.enabled &&
          collectionsAvailable(ctx, taskCollections)
            ? { workTasksAvailable: true }
            : {}),
          ...(controls?.features.find((f) => f.key === "cal")?.enabled &&
          collectionsAvailable(ctx, [...taskCollections, taskReminderCollection.name])
            ? { taskRemindersAvailable: true }
            : {}),
        };
      },
    }),
    defineOp({
      name: "tancrmCreateCompany",
      method: "POST",
      access: "content.write",
      description: "Create a private CRM company.",
      input: companyCreateInput,
      async run({ customFields, ...input }, ctx) {
        const userId = await staff(ctx, "write", [
          companyCollection.name,
          ...(customFields
            ? [customFieldConfigurationCollection.name, customFieldValueCollection.name]
            : []),
        ]);
        return saveCompany(await companySite(ctx, userId), userId, input, undefined, customFields);
      },
    }),
    defineOp({
      name: "tancrmListCompanyBusinessActivity",
      method: "POST",
      access: "content.read",
      description: "Read private business activity for a company.",
      input: z.strictObject({
        companyId: z.uuid(),
        offset: z.int().min(0).max(1_000_000).default(0),
        limit: z.int().min(1).max(100).default(25),
      }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [
          companyCollection.name,
          businessActivityCollection.name,
        ]);
        return listCompanyBusinessActivity(await companySite(ctx, user), input.companyId, input);
      },
    }),
    defineOp({
      name: "tancrmGetCompany",
      method: "POST",
      access: "content.read",
      description: "Read a private CRM company in the current site.",
      input: companyGetInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", [companyCollection.name]);
        return getCompany(await companySite(ctx, userId), input.id);
      },
    }),
    defineOp({
      name: "tancrmSearchCompanies",
      method: "POST",
      access: "content.read",
      description: "Find private CRM companies by literal name, business email and status.",
      input: companySearchOperationInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", [companyCollection.name]);
        return searchCompanies(await companySite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmUpdateCompany",
      method: "POST",
      access: "content.write",
      description: "Update private CRM company details at the observed revision.",
      input: companyUpdateInput,
      async run({ id, revision, customFields, ...details }, ctx) {
        const userId = await staff(ctx, "write", [
          companyCollection.name,
          ...(customFields
            ? [customFieldConfigurationCollection.name, customFieldValueCollection.name]
            : []),
        ]);
        return saveCompany(
          await companySite(ctx, userId),
          userId,
          details,
          { id, revision },
          customFields,
        );
      },
    }),
    defineOp({
      name: "tancrmAssociateCompany",
      method: "POST",
      access: "content.write",
      description: "Explicitly link one active contact with one active company.",
      input: associateCompanyInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", [
          contactCollection.name,
          companyCollection.name,
          companyAssociationCollection.name,
        ]);
        return associateCompany(await companySite(ctx, userId), userId, input);
      },
    }),
    defineOp({
      name: "tancrmUnlinkCompany",
      method: "POST",
      access: "content.write",
      description: "Remove one explicitly selected person-company relationship.",
      input: unlinkCompanyInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", [
          contactCollection.name,
          companyCollection.name,
          companyAssociationCollection.name,
        ]);
        return unlinkCompany(await companySite(ctx, userId), userId, input);
      },
    }),
    defineOp({
      name: "tancrmCompanyContacts",
      method: "POST",
      access: "content.read",
      description: "List a company's active contact relationships by stable page.",
      input: companyContactsInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", [
          contactCollection.name,
          companyCollection.name,
          companyAssociationCollection.name,
        ]);
        return listCompanyContacts(await companySite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmContactCompanies",
      method: "POST",
      access: "content.read",
      description: "List one contact's active company relationships by stable page.",
      input: contactCompaniesInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", [
          contactCollection.name,
          companyCollection.name,
          companyAssociationCollection.name,
        ]);
        return listContactCompanies(await companySite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmRemoveCompany",
      method: "POST",
      access: "content.write",
      description: "Remove a private CRM company and close its active contact relationships.",
      input: removeCompanyInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", [
          contactCollection.name,
          companyCollection.name,
          companyAssociationCollection.name,
        ]);
        return removeCompany(await companySite(ctx, userId), userId, input);
      },
    }),
    defineOp({
      name: "tancrmContactAccess",
      method: "POST",
      access: "content.read",
      description: "Check whether the current CRM reader can also save contacts.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const userId = await staff(ctx, "read");
        const writable = await canWrite(ctx.session, userId);
        const statusSettings = options.resolveSiteId
          ? await getStatusSettings(await staffSite(ctx, userId))
          : undefined;
        const controls = options.resolveSiteId
          ? await getFeatureControls(await staffSite(ctx, userId))
          : undefined;
        return {
          canWrite: writable,
          ...(statusSettings?.revision ? { statusSettings } : {}),
          ...(controls && !controls.features.find((feature) => feature.key === "b2bmode")?.enabled
            ? { companiesDisabled: true }
            : {}),
          ...(options.resolvePortalPrincipalId &&
          collectionsAvailable(ctx, [
            contactCollection.name,
            portalGrantCollection.name,
            portalPolicyCollection.name,
            featureControlsCollection.name,
          ])
            ? { portalGrantsAvailable: true }
            : {}),
          ...(options.enableDocumentPdf &&
          controls?.features.find((f) => f.key === "pdfinv")?.enabled &&
          controls?.features.find((f) => f.key === "quotebuilder")?.enabled &&
          collectionsAvailable(ctx, [contactCollection.name, proposalCollection.name])
            ? { proposalPdfAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          collectionsAvailable(ctx, [
            contactCollection.name,
            invoiceCollection.name,
            receiptCollection.name,
            reversalCollection.name,
          ])
            ? { reportsAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          controls?.features.find((f) => f.key === "transactions")?.enabled &&
          collectionsAvailable(ctx, [
            contactCollection.name,
            invoiceCollection.name,
            receiptCollection.name,
            reversalCollection.name,
            businessActivityCollection.name,
          ])
            ? { receiptLedgerAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          controls?.features.find((f) => f.key === "invbuilder")?.enabled &&
          collectionsAvailable(ctx, [
            contactCollection.name,
            invoiceCollection.name,
            invoiceSequenceCollection.name,
            businessActivityCollection.name,
          ])
            ? { invoicesAvailable: true }
            : {}),
          ...(options.resolveContactMailTransport &&
          controls?.features.find((f) => f.key === "quotebuilder")?.enabled &&
          collectionsAvailable(ctx, [
            ...mailHistoryCollections,
            eventTemplateCollection.name,
            proposalCollection.name,
            proposalSequenceCollection.name,
            businessActivityCollection.name,
          ])
            ? { proposalIssuanceAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          controls?.features.find((f) => f.key === "quotebuilder")?.enabled &&
          collectionsAvailable(ctx, [
            contactCollection.name,
            proposalCollection.name,
            proposalTemplateCollection.name,
          ])
            ? { proposalDraftsAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          controls?.features.find((f) => f.key === "quotebuilder")?.enabled &&
          collectionsAvailable(ctx, [contactCollection.name, proposalTemplateCollection.name])
            ? { proposalTemplatesAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          collectionsAvailable(ctx, [contactCollection.name, eventTemplateCollection.name])
            ? { eventMailTemplatesAvailable: true }
            : {}),
          ...(options.resolveSiteId && collectionsAvailable(ctx, mailHistoryCollections)
            ? {
                contactMailAvailable: true,
                contactMailConfigured: Boolean(options.resolveContactMailTransport),
              }
            : {}),
          ...(options.resolveSiteId && collectionsAvailable(ctx, suppressionCollections)
            ? { contactMailSuppressionAvailable: true }
            : {}),
          ...(collectionsAvailable(ctx, mergeCollections) ? { contactMergeAvailable: true } : {}),
          ...(collectionsAvailable(ctx, [tagCollection.name, tagMembershipCollection.name])
            ? { contactTagsAvailable: true }
            : {}),
          ...(options.resolveSiteId ? { contactListAvailable: true } : {}),
          ...(options.resolveSiteId &&
          collectionsAvailable(ctx, [
            contactCollection.name,
            featureControlsCollection.name,
            ...donationCollections.map((c) => c.name),
          ]) &&
          controls?.features.find((f) => f.key === "givewp")?.enabled
            ? { donationsAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          collectionsAvailable(ctx, storeDataCollections) &&
          controls?.features.find((f) => f.key === "woo-sync")?.enabled
            ? { storeSyncAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          controls?.features.find((f) => f.key === "csvimporterlite")?.enabled &&
          collectionsAvailable(ctx, csvImportDataCollections)
            ? { csvImportAvailable: true }
            : {}),
          ...(options.resolveSiteId &&
          collectionsAvailable(ctx, subscriberDataCollections) &&
          controls?.features.find((f) => f.key === "mailpoet")?.enabled
            ? { subscribersAvailable: true }
            : {}),
          ...(options.resolveSiteId && collectionsAvailable(ctx, segmentDataCollections)
            ? { contactCsvAvailable: true }
            : {}),
          ...(collectionsAvailable(ctx, segmentDataCollections)
            ? { contactSegmentsAvailable: true }
            : {}),
          ...(collectionsAvailable(ctx, incomingReviewCollections)
            ? { incomingReviewAvailable: true }
            : {}),
          ...(controls?.features.find((f) => f.key === "forms")?.enabled &&
          collectionsAvailable(ctx, [leadFormCollection.name, featureControlsCollection.name])
            ? { leadFormsAvailable: true }
            : {}),
          ...(controls?.features.find((f) => f.key === "cal")?.enabled &&
          collectionsAvailable(ctx, taskCollections)
            ? { workTasksAvailable: true }
            : {}),
          ...(controls?.features.find((f) => f.key === "cal")?.enabled &&
          collectionsAvailable(ctx, [...taskCollections, taskReminderCollection.name])
            ? { taskRemindersAvailable: true }
            : {}),
          ...(collectionsAvailable(ctx, [
            contactCollection.name,
            contactMergeCollection.name,
            attachmentCollection.name,
            attachmentBlobCollection.name,
          ])
            ? { contactAttachmentsAvailable: true }
            : {}),
          ...(collectionsAvailable(ctx, [
            contactCollection.name,
            contactNoteCollection.name,
            businessActivityCollection.name,
            activityCollection.name,
            contactMergeCollection.name,
          ])
            ? { contactTimelineAvailable: true }
            : {}),
          ...(options.allowEmailFreeContacts && options.resolveSiteId
            ? { emailFreeAllowed: true }
            : {}),
          ...(options.resolveContactOwnerId && options.resolveSiteId
            ? { canAssignOwner: writable }
            : {}),
          ...(options.resolveSiteId ? { customFieldsAvailable: customFieldsAvailable(ctx) } : {}),
        };
      },
    }),
    defineOp({
      name: "tancrmCreateContact",
      method: "POST",
      access: "content.write",
      description: "Create a private CRM contact.",
      input: z.strictObject({
        ...contactFields,
        aliases: contactAliases.optional(),
        email: contactFields.email.default(""),
        status: contactFields.status.optional(),
        customFields: customFieldChangesSchema.optional(),
      }),
      async run({ customFields, aliases, ...input }, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          ...(customFields
            ? [customFieldConfigurationCollection.name, customFieldValueCollection.name]
            : []),
        ]);
        return saveContact(
          input,
          user,
          undefined,
          customFields || aliases || (!input.email && options.allowEmailFreeContacts)
            ? await staffSite(ctx, user)
            : await optionalStaffSite(ctx, user),
          customFields,
          aliases,
          options.allowEmailFreeContacts === true,
        );
      },
    }),
    defineOp({
      name: "tancrmGetContact",
      method: "POST",
      access: "content.read",
      description: "Read a private CRM contact.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read");
        return getContact(input.id, await optionalStaffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmSearchContacts",
      method: "POST",
      access: "content.read",
      description: "Find private contacts by name, email and lifecycle status.",
      input: searchInput,
      async run(input, ctx) {
        const user = await staff(ctx, "read");
        return searchContacts(input, await optionalStaffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmUpdateContact",
      method: "POST",
      access: "content.write",
      description: "Replace editable contact details at the observed revision.",
      input: z.strictObject({
        ...contactFields,
        aliases: contactAliases.optional(),
        customFields: customFieldChangesSchema.optional(),
        id: z.uuid(),
        revision: z.int().positive(),
      }),
      async run({ id, revision, customFields, aliases, ...details }, ctx) {
        const user = await staff(ctx, "write", [
          contactCollection.name,
          ...(customFields
            ? [customFieldConfigurationCollection.name, customFieldValueCollection.name]
            : []),
        ]);
        return saveContact(
          details,
          user,
          { id, revision },
          customFields || aliases || (!details.email && options.allowEmailFreeContacts)
            ? await staffSite(ctx, user)
            : await optionalStaffSite(ctx, user),
          customFields,
          aliases,
          options.allowEmailFreeContacts === true,
        );
      },
    }),
    defineOp({
      name: "tancrmListIncoming",
      method: "POST",
      access: "content.read",
      description: "List private pending CRM activity for the current site.",
      input: incomingListInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", incomingReviewCollections);
        return listIncoming(await staffSite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmGetIncoming",
      method: "POST",
      access: "content.read",
      description: "Inspect a private CRM incoming item in the current site.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const userId = await staff(ctx, "read", incomingReviewCollections);
        return getIncoming(await staffSite(ctx, userId), input.id);
      },
    }),
    defineOp({
      name: "tancrmResolveIncoming",
      method: "POST",
      access: "content.write",
      description: "Link or dismiss a pending CRM incoming item after staff review.",
      input: incomingReviewInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", incomingReviewCollections);
        return resolveIncoming(await staffSite(ctx, userId), userId, input, async (scope, tx) =>
          scope.sourceId === "native-form"
            ? collectionsAvailable(ctx, [leadFormCollection.name]) &&
              nativeFormExists(scope.siteId, scope.instanceId, tx)
            : sourceIsActive(scope),
        );
      },
    }),
    defineOp({
      name: "tancrmCreateIdentityLink",
      method: "POST",
      access: "content.write",
      description: "Create a private source identity link after independent proof verification.",
      input: identityLinkInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write");
        const siteId = await staffSite(ctx, userId);
        let source: ReturnType<typeof sourceContextSchema.parse>;
        try {
          source = sourceContextSchema.parse({
            siteId,
            sourceId: input.sourceId,
            instanceId: input.instanceId,
            state: "active",
          });
        } catch {
          throw new CmsError("CRM staff access required.", "FORBIDDEN");
        }
        if (!(await sourceIsActive(source)) || !ctx.request || !options.verifyIdentityProof) {
          throw new CmsError("CRM staff access required.", "FORBIDDEN");
        }
        const proof = await verifyIncomingIdentityProof(
          ctx.request,
          {
            siteId: source.siteId,
            sourceId: source.sourceId,
            instanceId: source.instanceId,
          },
          options.verifyIdentityProof,
        );
        return createIdentityLink(source, proof, input.contactId, userId, sourceIsActive);
      },
    }),
    defineOp({
      name: "tancrmRevokeIdentityLink",
      method: "POST",
      access: "content.write",
      description: "Revoke a private source identity link for the current site.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const userId = await staff(ctx, "write");
        return revokeIdentityLink(await staffSite(ctx, userId), input.id, userId);
      },
    }),
    defineOp({
      name: "tancrmListPortalGrants",
      method: "POST",
      access: "content.read",
      description: "List private portal grants attached to one contact in the current site.",
      input: contactRecordsListInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", [
          contactCollection.name,
          portalGrantCollection.name,
        ]);
        return listPortalGrants(await staffSite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmCreatePortalGrant",
      method: "POST",
      access: "content.write",
      description: "Attach a host-resolved portal principal to one contact.",
      input: portalGrantInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", [
          contactCollection.name,
          portalGrantCollection.name,
          portalPolicyCollection.name,
          featureControlsCollection.name,
        ]);
        const siteId = await staffSite(ctx, userId);
        if (!options.resolvePortalPrincipalId) {
          throw new CmsError("CRM staff access required.", "FORBIDDEN");
        }
        let principalId: string | undefined;
        try {
          principalId = await options.resolvePortalPrincipalId({
            userId,
            siteId,
            contactId: input.contactId,
            principalRef: input.principalRef,
            request: ctx.request,
          });
        } catch {
          throw new CmsError("CRM staff access required.", "FORBIDDEN");
        }
        if (!principalId) {
          throw new CmsError("CRM staff access required.", "FORBIDDEN");
        }
        return createPortalGrant(siteId, input.contactId, principalId, userId);
      },
    }),
    defineOp({
      name: "tancrmRevokePortalGrant",
      method: "POST",
      access: "content.write",
      description: "Revoke a private portal grant in the current site with staff attribution.",
      input: z.strictObject({ id: z.uuid() }),
      async run(input, ctx) {
        const userId = await staff(ctx, "write", [
          contactCollection.name,
          portalGrantCollection.name,
        ]);
        return revokePortalGrant(await staffSite(ctx, userId), input.id, userId);
      },
    }),
    defineOp({
      name: "tancrmListProposalTemplates",
      method: "POST",
      access: "content.read",
      description: "List private proposal templates.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "read", [proposalTemplateCollection.name]);
        return listProposalTemplates(await staffSite(ctx, user));
      },
    }),
    defineOp({
      name: "tancrmGetProposalTemplate",
      method: "POST",
      access: "content.read",
      description: "Read a private proposal template revision.",
      input: z.strictObject({ id: z.uuid(), revision: z.int().positive().optional() }),
      async run(input, ctx) {
        const user = await staff(ctx, "read", [proposalTemplateCollection.name]);
        return getProposalTemplate(await staffSite(ctx, user), input.id, input.revision);
      },
    }),
    defineOp({
      name: "tancrmInitializeProposalTemplate",
      method: "POST",
      access: "content.write",
      description: "Initialize the site proposal example without overwriting edits.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const user = await staff(ctx, "write", [proposalTemplateCollection.name]);
        return initializeProposalTemplate(await staffSite(ctx, user), user);
      },
    }),
    defineOp({
      name: "tancrmSaveProposalTemplate",
      method: "POST",
      access: "content.write",
      description: "Append a private proposal template revision.",
      input: proposalTemplateSave,
      async run(input, ctx) {
        const user = await staff(ctx, "write", [proposalTemplateCollection.name]);
        return saveProposalTemplate(await staffSite(ctx, user), user, input);
      },
    }),
    defineOp({
      name: "tancrmListEventMailTemplates",
      method: "POST",
      access: "content.read",
      description: "List private event mail templates for the current site.",
      input: z.strictObject({}),
      async run(_input, ctx) {
        const userId = await staff(ctx, "read", [
          contactCollection.name,
          eventTemplateCollection.name,
        ]);
        return listEventMailTemplates(await staffSite(ctx, userId));
      },
    }),
    defineOp({
      name: "tancrmPreviewEventMailTemplate",
      method: "POST",
      access: "content.read",
      description: "Preview an event template with synthetic data.",
      input: eventTemplatePreviewInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", [
          contactCollection.name,
          eventTemplateCollection.name,
        ]);
        await staffSite(ctx, userId);
        return previewEventMailTemplate(input);
      },
    }),
    defineOp({
      name: "tancrmSaveEventMailTemplate",
      method: "POST",
      access: "content.write",
      description: "Append a private event template revision.",
      input: eventTemplateSaveInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", [
          contactCollection.name,
          eventTemplateCollection.name,
        ]);
        return saveEventMailTemplate(await staffSite(ctx, userId), userId, input);
      },
    }),
    defineOp({
      name: "tancrmScheduleTemplatedContactMail",
      method: "POST",
      access: "content.write",
      description: "Render the current contact template and queue its private snapshot.",
      input: contactMailTemplateInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", [
          ...mailCollections,
          eventTemplateCollection.name,
        ]);
        const site = await staffSite(ctx, userId);
        let transport: string;
        try {
          transport = mailReference(128).parse(
            await options.resolveContactMailTransport?.({
              siteId: site,
              userId,
              kind: input.kind,
              purpose: input.purpose,
              request: ctx.request,
            }),
          );
        } catch {
          throw new CmsError("Contact mail transport is not configured.", "NOT_CONFIGURED");
        }
        return scheduleTemplatedContactMail(site, userId, transport, input);
      },
    }),
    defineOp({
      name: "tancrmScheduleContactMail",
      method: "POST",
      access: "content.write",
      description: "Queue a private message for one contact through the configured transport.",
      input: contactMailInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", mailCollections);
        const site = await staffSite(ctx, userId);
        let transport: string;
        try {
          transport = mailReference(128).parse(
            await options.resolveContactMailTransport?.({
              siteId: site,
              userId,
              kind: input.kind,
              purpose: input.purpose,
              request: ctx.request,
            }),
          );
        } catch {
          throw new CmsError("Contact mail transport is not configured.", "NOT_CONFIGURED");
        }
        return scheduleContactMail(site, userId, transport, input);
      },
    }),
    defineOp({
      name: "tancrmListContactMail",
      method: "POST",
      access: "content.read",
      description: "List private contact mail status.",
      input: contactMailListInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", mailHistoryCollections);
        return listContactMail(await staffSite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmGetContactMailSuppression",
      method: "POST",
      access: "content.read",
      description: "Read the effective private contact mail preference.",
      input: suppressionGetInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", suppressionCollections);
        return getContactMailSuppression(await staffSite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmListContactMailSuppression",
      method: "POST",
      access: "content.read",
      description: "List attributed private mail preference changes for one contact.",
      input: suppressionListInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read", suppressionCollections);
        return listContactMailSuppression(await staffSite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmSetContactMailSuppression",
      method: "POST",
      access: "content.write",
      description: "Record an attributed, reviewed contact mail preference.",
      input: suppressionSetInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write", suppressionCollections);
        return setContactMailSuppression(await staffSite(ctx, userId), userId, input);
      },
    }),
    defineOp({
      name: "tancrmListMarketingConsentEvents",
      method: "POST",
      access: "content.read",
      description: "List private marketing-consent events attached to one contact.",
      input: contactRecordsListInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "read");
        return listMarketingConsentEvents(await staffSite(ctx, userId), input);
      },
    }),
    defineOp({
      name: "tancrmRecordMarketingConsent",
      method: "POST",
      access: "content.write",
      description: "Append an evidence-backed marketing-consent event for one contact.",
      input: marketingConsentInput,
      async run(input, ctx) {
        const userId = await staff(ctx, "write");
        const siteId = await staffSite(ctx, userId);
        return recordMarketingConsent(siteId, userId, input satisfies RecordMarketingConsentInput);
      },
    }),
  ];
  return definePlugin({ definition: tancrmDefinition, runtime: { ops } });
}

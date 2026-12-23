import { donationCollections } from "./donation-model.ts";
import {
  storeConnectionCollection,
  storeOrderCollection,
  storeEventCollection,
  storeBindingCollection,
} from "./store-sync-model.ts";
import { csvImportCollections } from "./csv-import-model.ts";
import { apiReceiptCollection } from "./crm-api-model.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import { receiptCollection, reversalCollection } from "./receipt-ledger-model.ts";
import { invoiceCollection, invoiceSequenceCollection } from "./invoice-model.ts";
import { proposalSequenceCollection } from "./proposal-draft-model.ts";
import { proposalCollection } from "./proposal-draft-model.ts";
import { proposalTemplateCollection } from "./proposal-template-model.ts";
import { businessActivityCollection } from "./business-activity-model.ts";
import { mailOpenCollection } from "./mail-open-model.ts";
import { eventTemplateCollection } from "./event-mail-template-model.ts";
import { contactMailCollection } from "./contact-mail-model.ts";
import { suppressionCollection } from "./contact-mail-suppression-model.ts";
import { leadFormCollection } from "./lead-form-model.ts";
import { defineCollection, definePluginDefinition } from "@tanstack/cms-core/definition";
import { taskReminderCollection } from "./task-reminder-model.ts";
import { workTaskCollection } from "./work-task-model.ts";
import { installationMigrationCollection } from "./installation-migration-model.ts";
import { contactMergeCollection } from "./contact-merge-model.ts";
import { contactNoteCollection } from "./contact-timeline-model.ts";
import { attachmentBlobCollection, attachmentCollection } from "./contact-attachment-model.ts";
import { tagCollection, tagMembershipCollection } from "./contact-tag-model.ts";
import { segmentCollection } from "./contact-segment-model.ts";
import { statusSettingsCollection } from "./status-model.ts";
import { contactListPreferencesCollection } from "./contact-list-model.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { privateSystemCollection } from "./incoming-model.ts";
import { companyCollections } from "./company-model.ts";
import { customFieldCollections } from "./custom-field-model.ts";
import { incomingCollections } from "./incoming-model.ts";

export const contactStatuses = ["lead", "customer"] as const;
const privateField = { read: [], write: [] };

export const contactCollection = defineCollection({
  name: "tancrm_contact",
  label: "CRM contacts",
  titleField: "name",
  system: true,
  access: { read: [], write: [], create: [], update: [], publish: [], delete: [] },
  hooks: {
    preValidate({ doc }) {
      if (doc.published || doc.publishAt || doc.unpublishAt) {
        throw new Error("CRM contacts must remain private.");
      }
    },
  },
  fields: [
    { name: "siteId", label: "Site", type: "text", access: privateField },
    { name: "name", label: "Name", type: "text", required: true, access: privateField },
    { name: "ownerId", label: "Staff owner", type: "text", access: privateField },
    { name: "ownerAssignedAt", label: "Owner assigned at", type: "datetime", access: privateField },
    { name: "ownerAssignedBy", label: "Owner assigned by", type: "text", access: privateField },
    {
      name: "email",
      label: "Primary email",
      type: "text",
      unique: true,
      access: privateField,
    },
    {
      name: "status",
      label: "Status",
      type: "text",
      required: true,
      defaultValue: "lead",
      access: privateField,
    },
    { name: "aliases", label: "Email aliases", type: "json", access: privateField },
    { name: "aliasSearch", label: "Email alias search", type: "text", access: privateField },
    { name: "address1", label: "Address line 1", type: "text", access: privateField },
    { name: "address2", label: "Address line 2", type: "text", access: privateField },
    { name: "city", label: "City", type: "text", access: privateField },
    { name: "county", label: "County", type: "text", access: privateField },
    { name: "postcode", label: "Postcode", type: "text", access: privateField },
    { name: "country", label: "Country", type: "text", access: privateField },
    {
      name: "secondaryAddress1",
      label: "Second address line 1",
      type: "text",
      access: privateField,
    },
    {
      name: "secondaryAddress2",
      label: "Second address line 2",
      type: "text",
      access: privateField,
    },
    { name: "secondaryCity", label: "Second city", type: "text", access: privateField },
    { name: "secondaryCounty", label: "Second county", type: "text", access: privateField },
    { name: "secondaryPostcode", label: "Second postcode", type: "text", access: privateField },
    { name: "secondaryCountry", label: "Second country", type: "text", access: privateField },
  ],
});

export const contactAddressSettingsCollection = privateSystemCollection({
  name: "tancrm_contact_address_settings",
  label: "CRM contact address settings",
  titleField: "secondAddressLabel",
  fields: [
    {
      name: "secondAddressEnabled",
      label: "Second address enabled",
      type: "boolean",
      required: true,
      defaultValue: true,
      access: privateField,
    },
    {
      name: "secondAddressLabel",
      label: "Second address label",
      type: "text",
      required: true,
      defaultValue: "Second Address",
      access: privateField,
    },
    {
      name: "updatedAt",
      label: "Updated at",
      type: "datetime",
      required: true,
      access: privateField,
    },
    { name: "updatedBy", label: "Updated by", type: "text", required: true, access: privateField },
  ],
});

export const tancrmDefinition = definePluginDefinition({
  name: "tancrm",
  collections: [
    contactCollection,
    suppressionCollection,
    contactMailCollection,
    mailOpenCollection,
    eventTemplateCollection,
    proposalTemplateCollection,
    proposalCollection,
    proposalSequenceCollection,
    invoiceCollection,
    invoiceSequenceCollection,
    portalPolicyCollection,
    receiptCollection,
    reversalCollection,
    contactAddressSettingsCollection,
    contactMergeCollection,
    contactNoteCollection,
    businessActivityCollection,
    workTaskCollection,
    leadFormCollection,
    taskReminderCollection,
    attachmentCollection,
    attachmentBlobCollection,
    tagCollection,
    tagMembershipCollection,
    segmentCollection,
    installationMigrationCollection,
    statusSettingsCollection,
    contactListPreferencesCollection,
    featureControlsCollection,
    ...companyCollections,
    ...customFieldCollections,
    ...incomingCollections,
    ...donationCollections,
    ...csvImportCollections,
    storeConnectionCollection,
    storeOrderCollection,
    storeEventCollection,
    storeBindingCollection,
    apiReceiptCollection,
  ] as const,
});

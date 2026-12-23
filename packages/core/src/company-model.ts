import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

const id = z.uuid();
const siteId = z.string().trim().min(1).max(128);
const actorId = z.string().trim().min(1).max(128);
const isoTimestamp = z.iso.datetime({ offset: true });
const emptyOptionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((value) => (value.length === 0 ? undefined : value))
    .optional();
const companyEmail = z
  .union([z.string().trim().toLowerCase().max(254).pipe(z.email()), z.literal("")])
  .transform((value) => (value.length === 0 ? undefined : value))
  .optional();

export const companyStatusSchema = z.enum(["lead", "customer"]);

export const companyProfileSchema = z.strictObject({
  name: z.string().trim().min(1).max(200),
  status: companyStatusSchema.default("lead"),
  email: companyEmail,
  address1: emptyOptionalText(200),
  address2: emptyOptionalText(200),
  city: emptyOptionalText(120),
  county: emptyOptionalText(120),
  postcode: emptyOptionalText(40),
  country: emptyOptionalText(120),
  secondaryAddress1: emptyOptionalText(200),
  secondaryAddress2: emptyOptionalText(200),
  secondaryCity: emptyOptionalText(120),
  secondaryCounty: emptyOptionalText(120),
  secondaryPostcode: emptyOptionalText(40),
  secondaryCountry: emptyOptionalText(120),
  mainPhone: emptyOptionalText(60),
  secondaryPhone: emptyOptionalText(60),
  twitter: emptyOptionalText(250),
  linkedin: emptyOptionalText(250),
  facebook: emptyOptionalText(250),
});

const companyDocumentBaseSchema = z.strictObject({
  siteId,
  ...companyProfileSchema.shape,
  createdAt: isoTimestamp,
  updatedAt: isoTimestamp,
  createdBy: actorId,
  updatedBy: actorId,
  deletedAt: isoTimestamp.optional(),
  deletedBy: actorId.optional(),
});

export const companyDocumentSchema = companyDocumentBaseSchema.superRefine((company, context) => {
  if ((company.deletedAt !== undefined) !== (company.deletedBy !== undefined)) {
    context.addIssue({ code: "custom", message: "Company removal needs an actor and timestamp." });
  }
});

export const companyRecordSchema = companyDocumentSchema.extend({
  id,
  revision: z.int().positive(),
});

export const companyAssociationDocumentSchema = z
  .strictObject({
    siteId,
    contactId: id,
    companyId: id,
    state: z.enum(["active", "removed"]),
    createdAt: isoTimestamp,
    createdBy: actorId,
    removedAt: isoTimestamp.optional(),
    removedBy: actorId.optional(),
  })
  .superRefine((association, context) => {
    const hasRemovalTime = association.removedAt !== undefined;
    const hasRemovalActor = association.removedBy !== undefined;
    if (
      hasRemovalTime !== hasRemovalActor ||
      (association.state === "removed") !== hasRemovalTime
    ) {
      context.addIssue({
        code: "custom",
        message: "Relationship removal state and attribution must agree.",
      });
    }
  });

export const companyAssociationSchema = companyAssociationDocumentSchema.extend({
  id,
  revision: z.int().positive(),
});

export const companySearchInput = z.strictObject({
  query: z.string().trim().max(160).optional(),
  status: companyStatusSchema.optional(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});

export const relationshipPageInput = z.strictObject({
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});

const privateField = { read: [], write: [] } as const;
const textField = (name: string, label: string, required = false) => ({
  name,
  label,
  type: "text" as const,
  ...(required ? { required: true } : null),
  access: privateField,
});
const dateField = (name: string, label: string) => ({
  name,
  label,
  type: "datetime" as const,
  access: privateField,
});

export const companyCollection = privateSystemCollection({
  name: "tancrm_company",
  label: "CRM companies",
  titleField: "status",
  fields: [
    textField("siteId", "Site", true),
    textField("name", "Company name", true),
    {
      name: "status",
      label: "Status",
      type: "select" as const,
      required: true,
      defaultValue: "lead",
      options: ["lead", "customer"],
      access: privateField,
    },
    textField("email", "Business email"),
    textField("address1", "Address line 1"),
    textField("address2", "Address line 2"),
    textField("city", "City"),
    textField("county", "County"),
    textField("postcode", "Postcode"),
    textField("country", "Country"),
    textField("secondaryAddress1", "Secondary address line 1"),
    textField("secondaryAddress2", "Secondary address line 2"),
    textField("secondaryCity", "Secondary city"),
    textField("secondaryCounty", "Secondary county"),
    textField("secondaryPostcode", "Secondary postcode"),
    textField("secondaryCountry", "Secondary country"),
    textField("mainPhone", "Main phone"),
    textField("secondaryPhone", "Secondary phone"),
    textField("twitter", "Twitter identifier"),
    textField("linkedin", "LinkedIn identifier"),
    textField("facebook", "Facebook identifier"),
    dateField("createdAt", "Created at"),
    dateField("updatedAt", "Updated at"),
    textField("createdBy", "Created by", true),
    textField("updatedBy", "Updated by", true),
    dateField("deletedAt", "Removed at"),
    textField("deletedBy", "Removed by"),
  ],
});

export const companyAssociationCollection = privateSystemCollection({
  name: "tancrm_company_association",
  label: "CRM company relationships",
  titleField: "state",
  fields: [
    textField("siteId", "Site", true),
    textField("contactId", "Contact ID", true),
    textField("companyId", "Company ID", true),
    {
      name: "state",
      label: "State",
      type: "select" as const,
      required: true,
      defaultValue: "active",
      options: ["active", "removed"],
      access: privateField,
    },
    dateField("createdAt", "Created at"),
    textField("createdBy", "Created by", true),
    dateField("removedAt", "Removed at"),
    textField("removedBy", "Removed by"),
  ],
});

export const companyCollections = [companyCollection, companyAssociationCollection] as const;

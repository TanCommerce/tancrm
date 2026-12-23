import { z } from "zod";

export const contact = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  aliases: z.array(z.string()).max(50).optional(),
  status: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
  address1: z.string().optional(),
  address2: z.string().optional(),
  city: z.string().optional(),
  county: z.string().optional(),
  postcode: z.string().optional(),
  country: z.string().optional(),
  secondaryAddress1: z.string().optional(),
  secondaryAddress2: z.string().optional(),
  secondaryCity: z.string().optional(),
  secondaryCounty: z.string().optional(),
  secondaryPostcode: z.string().optional(),
  secondaryCountry: z.string().optional(),
  ownerId: z.string().min(1).optional(),
  ownerAssignedAt: z.iso.datetime({ offset: true }).optional(),
  ownerAssignedBy: z.string().min(1).optional(),
  revision: z.int().positive(),
});
export type Contact = z.infer<typeof contact>;
export const statusSettings = z.object({
  statuses: z.array(z.object({ key: z.string(), label: z.string(), active: z.boolean() })),
  display: z
    .object({
      columns: z.array(z.enum(["name", "email", "status"])),
      sort: z.object({
        field: z.enum(["id", "name", "email", "status"]),
        dir: z.enum(["asc", "desc"]),
      }),
    })
    .optional(),
  defaultStatus: z.string(),
  revision: z.int().nonnegative(),
});
export type StatusSettings = z.infer<typeof statusSettings>;
export const defaultStatusSettings: StatusSettings = {
  statuses: [
    { key: "lead", label: "Lead", active: true },
    { key: "customer", label: "Customer", active: true },
    { key: "refused", label: "Refused", active: true },
    { key: "cancelled-customer", label: "Cancelled by Customer", active: true },
    { key: "cancelled-pre-quote", label: "Cancelled by Us (Pre-Quote)", active: true },
    { key: "cancelled-post-quote", label: "Cancelled by Us (Post-Quote)", active: true },
  ],
  defaultStatus: "lead",
  revision: 0,
  display: { columns: ["name", "email", "status"], sort: { field: "id", dir: "asc" } },
};
export const results = z.object({ items: z.array(contact).max(100), hasMore: z.boolean() });
export const access = z.object({
  canWrite: z.boolean(),
  statusSettings: statusSettings.optional(),
  companiesDisabled: z.boolean().optional(),
  contactMergeAvailable: z.boolean().optional(),
  contactTimelineAvailable: z.boolean().optional(),
  contactMailSuppressionAvailable: z.boolean().optional(),
  contactMailAvailable: z.boolean().optional(),
  contactMailConfigured: z.boolean().optional(),
  eventMailTemplatesAvailable: z.boolean().optional(),
  portalGrantsAvailable: z.boolean().optional(),
  proposalPdfAvailable: z.boolean().optional(),
  reportsAvailable: z.boolean().optional(),
  csvImportAvailable: z.boolean().optional(),
  storeSyncAvailable: z.boolean().optional(),
  subscribersAvailable: z.boolean().optional(),
  donationsAvailable: z.boolean().optional(),
  contactCsvAvailable: z.boolean().optional(),
  receiptLedgerAvailable: z.boolean().optional(),
  invoicesAvailable: z.boolean().optional(),
  proposalIssuanceAvailable: z.boolean().optional(),
  proposalDraftsAvailable: z.boolean().optional(),
  proposalTemplatesAvailable: z.boolean().optional(),
  contactAttachmentsAvailable: z.boolean().optional(),
  companyBusinessActivityAvailable: z.boolean().optional(),
  workTasksAvailable: z.boolean().optional(),
  leadFormsAvailable: z.boolean().optional(),
  incomingReviewAvailable: z.boolean().optional(),
  taskRemindersAvailable: z.boolean().optional(),

  contactSegmentsAvailable: z.boolean().optional(),
  contactTagsAvailable: z.boolean().optional(),
  contactListAvailable: z.boolean().optional(),
  emailFreeAllowed: z.boolean().optional(),
  canAssignOwner: z.boolean().optional(),
  customFieldsAvailable: z.boolean().optional(),
});
export const contactAddressSettings = z.object({
  secondAddressEnabled: z.boolean(),
  secondAddressLabel: z.string().min(1).max(80),
  revision: z.int().nonnegative(),
});
export type ContactAddressSettings = z.infer<typeof contactAddressSettings>;

export const company = z.strictObject({
  id: z.uuid(),
  siteId: z.string(),
  name: z.string(),
  status: z.enum(["lead", "customer"]),
  email: z.string().optional(),
  address1: z.string().optional(),
  address2: z.string().optional(),
  city: z.string().optional(),
  county: z.string().optional(),
  postcode: z.string().optional(),
  country: z.string().optional(),
  secondaryAddress1: z.string().optional(),
  secondaryAddress2: z.string().optional(),
  secondaryCity: z.string().optional(),
  secondaryCounty: z.string().optional(),
  secondaryPostcode: z.string().optional(),
  secondaryCountry: z.string().optional(),
  mainPhone: z.string().optional(),
  secondaryPhone: z.string().optional(),
  twitter: z.string().optional(),
  linkedin: z.string().optional(),
  facebook: z.string().optional(),
  revision: z.int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  createdBy: z.string(),
  updatedBy: z.string(),
  deletedAt: z.iso.datetime({ offset: true }).optional(),
  deletedBy: z.string().optional(),
});
export type Company = z.infer<typeof company>;
export const companyResults = z.object({ items: z.array(company).max(100), hasMore: z.boolean() });
export const companyLink = z.object({
  associationId: z.uuid(),
  associationRevision: z.int().positive(),
  companyId: z.uuid(),
  id: z.uuid(),
  name: z.string(),
  status: z.enum(["lead", "customer"]),
  email: z.string().optional(),
});
export const companyLinks = z.object({
  items: z.array(companyLink).max(100),
  hasMore: z.boolean(),
});
export const contactLink = z.object({
  associationId: z.uuid(),
  associationRevision: z.int().positive(),
  contactId: z.uuid(),
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/),
});
export const contactLinks = z.object({
  items: z.array(contactLink).max(100),
  hasMore: z.boolean(),
});
export const association = z.strictObject({
  id: z.uuid(),
  siteId: z.string(),
  contactId: z.uuid(),
  companyId: z.uuid(),
  state: z.enum(["active", "removed"]),
  revision: z.int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  createdBy: z.string(),
  removedAt: z.iso.datetime({ offset: true }).optional(),
  removedBy: z.string().optional(),
});

export class RequestError extends Error {
  constructor(
    readonly status: number,
    readonly reason?: string,
  ) {
    super("Contact request failed");
  }
}

// Check denial on every response, even if the UI has moved on to another request.
export async function post<T>(
  operation: string,
  input: object,
  schema: z.ZodType<T>,
  deny: () => void,
) {
  const response = await fetch("/api/cms/v1/ops/tancrm" + operation, {
    method: "POST",
    credentials: "same-origin",
    mode: "same-origin",
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(20_000),
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (response.status === 401 || response.status === 403) {
    deny();
  }
  if (response.status === 409) {
    const body: unknown = await response.json();
    const conflict = z
      .object({
        error: z.object({ code: z.literal("CONFLICT"), details: z.object({ reason: z.string() }) }),
      })
      .safeParse(body);
    throw new RequestError(409, conflict.data?.error.details.reason);
  }
  if (!response.ok) {
    throw new RequestError(response.status);
  }
  const body: unknown = await response.json();
  return z.object({ result: schema }).parse(body).result;
}

export const mergePreview = z.object({
  primaryId: z.uuid(),
  secondaryId: z.uuid(),
  primaryRevision: z.int().positive(),
  secondaryRevision: z.int().positive(),
  fields: z.array(
    z.object({
      field: z.string(),
      action: z.enum(["fill", "retain"]),
      primary: z.unknown(),
      secondary: z.unknown(),
    }),
  ),
  companyLinks: z.int().nonnegative(),
  sourceTags: z.int().nonnegative(),
  security: z.string(),
  previewHash: z.string().regex(/^[a-f0-9]{64}$/),
  sourceIdentityLinks: z.int().nonnegative(),
  sourcePortalGrants: z.int().nonnegative(),
});
export const mergeResult = z.object({
  primaryId: z.uuid(),
  secondaryId: z.uuid(),
  revision: z.int().positive(),
  mergedAt: z.iso.datetime({ offset: true }),
});
export const contactListPreferences = z.object({
  columns: z
    .array(z.enum(["name", "email", "status"]))
    .min(1)
    .max(3),
  sort: z.object({
    field: z.enum(["id", "name", "email", "status"]),
    dir: z.enum(["asc", "desc"]),
  }),
  revision: z.int().nonnegative(),
});
export type ContactListPreferences = z.infer<typeof contactListPreferences>;

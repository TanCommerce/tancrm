import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";
import { invoiceCalculationInput } from "./invoice-calculation.ts";

const title = z.string().trim().min(1).max(200);
const content = z.string().trim().min(1).max(12_000);
const templateReference = z.strictObject({ id: z.uuid(), revision: z.int().positive() });
export const proposalDraftInput = z.union([
  z
    .strictObject({
      key: z.uuid(),
      contactId: z.uuid(),
      template: templateReference.optional(),
      title: title.optional(),
      content: content.optional(),
      pricing: invoiceCalculationInput,
    })
    .refine((input) => Boolean(input.template || (input.title && input.content))),
  z.strictObject({
    id: z.uuid(),
    revision: z.int().positive(),
    title,
    content,
    pricing: invoiceCalculationInput,
  }),
]);
export const proposalDraftDocument = z.object({
  siteId: z.string().min(1).max(255),
  contactId: z.uuid(),
  createKey: z.uuid(),
  createHash: z.string().regex(/^[a-f0-9]{64}$/),
  template: templateReference.optional(),
  title,
  content,
  pricing: invoiceCalculationInput,
  total: z.unknown(),
  state: z.enum(["draft", "issued", "accepted"]),
  number: z.string().min(1).max(64).optional(),
  issuedFromRevision: z.int().positive().optional(),
  issuedAt: z.iso.datetime().optional(),
  issuedBy: z.string().min(1).max(128).optional(),
  acceptedAt: z.iso.datetime().optional(),
  acceptedPrincipal: z.string().min(1).max(128).optional(),
  createdBy: z.string().min(1).max(128),
  updatedBy: z.string().min(1).max(128),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  _revision: z.int().positive(),
});
export const proposalCollection = privateSystemCollection({
  name: "tancrm_proposal",
  label: "CRM private proposals",
  titleField: "title",
  fields: [
    ...[
      "siteId",
      "contactId",
      "createKey",
      "createHash",
      "title",
      "state",
      "createdBy",
      "updatedBy",
      "number",
      "issuedAt",
      "issuedBy",
      "acceptedAt",
      "acceptedPrincipal",
    ].map((name) => ({
      name,
      label: name,
      type: "text" as const,
      access: { read: [], write: [] },
    })),
    {
      name: "issuedFromRevision",
      label: "Issued from revision",
      type: "number",
      access: { read: [], write: [] },
    },
    ...["template", "content", "pricing", "total"].map((name) => ({
      name,
      label: name,
      type: name === "content" ? ("textarea" as const) : ("json" as const),
      access: { read: [], write: [] },
    })),
  ],
});

export const proposalSequenceCollection = privateSystemCollection({
  name: "tancrm_proposal_sequence",
  label: "CRM proposal numbering",
  titleField: "siteId",
  fields: [
    { name: "siteId", label: "Site", type: "text", access: { read: [], write: [] } },
    { name: "lastNumber", label: "Last number", type: "number", access: { read: [], write: [] } },
  ],
});

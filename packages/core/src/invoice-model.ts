import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";
import { invoiceCalculationInput } from "./invoice-calculation.ts";

export const invoiceIssueInput = z.strictObject({
  key: z.uuid(),
  contactId: z.uuid(),
  pricing: invoiceCalculationInput,
});
export const invoiceDocument = invoiceIssueInput.extend({
  siteId: z.string().min(1).max(255),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
  number: z.string().regex(/^I-[1-9]\d*$/),
  total: z.unknown(),
  state: z.literal("issued"),
  issuedBy: z.string().min(1).max(128),
  issuedAt: z.iso.datetime(),
  sourceRef: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  sourceLifecycle: z.enum(["active", "deleted"]).optional(),
  proposalId: z.uuid().optional(),
  proposalRevision: z.int().positive().optional(),
  _revision: z.int().positive(),
});
export const invoiceCollection = privateSystemCollection({
  name: "tancrm_invoice",
  label: "CRM private invoices",
  titleField: "number",
  fields: [
    ...[
      "siteId",
      "key",
      "contactId",
      "requestHash",
      "number",
      "state",
      "issuedBy",
      "sourceRef",
      "sourceLifecycle",
      "proposalId",
    ].map((name) => ({
      name,
      label: name,
      type: "text" as const,
      access: { read: [], write: [] },
    })),
    ...["pricing", "total"].map((name) => ({
      name,
      label: name,
      type: "json" as const,
      access: { read: [], write: [] },
    })),
    {
      name: "proposalRevision",
      label: "Proposal revision",
      type: "number",
      access: { read: [], write: [] },
    },
    { name: "issuedAt", label: "Issued at", type: "datetime", access: { read: [], write: [] } },
  ],
});
export const invoiceSequenceCollection = privateSystemCollection({
  name: "tancrm_invoice_sequence",
  label: "CRM invoice numbering",
  titleField: "siteId",
  fields: [
    { name: "siteId", label: "Site", type: "text", access: { read: [], write: [] } },
    { name: "lastNumber", label: "Last number", type: "number", access: { read: [], write: [] } },
  ],
});

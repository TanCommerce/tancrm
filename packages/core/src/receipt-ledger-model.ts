import { z } from "zod";
import {
  normalizedIdentifierSchema,
  opaqueReferenceSchema,
  privateSystemCollection,
} from "./incoming-model.ts";

const minor = z.int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const reference = opaqueReferenceSchema(128);
const status = z.enum(["pending", "failed", "settled"]);
export const receiptInput = z
  .strictObject({
    invoiceId: z.uuid(),
    source: normalizedIdentifierSchema,
    externalId: reference,
    currency: z.string().regex(/^[A-Z]{3}$/),
    amountMinor: minor.positive(),
    feeMinor: minor,
    taxMinor: minor,
    discountMinor: minor,
    occurredAt: z.iso.datetime({ offset: true }),
    status,
  })
  .refine((data) => data.feeMinor <= data.amountMinor && data.taxMinor <= data.amountMinor);
export const receiptDocument = z.object({
  siteId: z.string().min(1).max(255),
  contactId: z.uuid(),
  invoiceId: z.uuid(),
  source: normalizedIdentifierSchema,
  externalId: reference,
  currency: z.string().regex(/^[A-Z]{3}$/),
  amountMinor: minor.positive(),
  feeMinor: minor,
  taxMinor: minor,
  discountMinor: minor,
  occurredAt: z.iso.datetime({ offset: true }),
  initialStatus: status,
  status,
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdBy: z.string().min(1).max(128),
  updatedBy: z.string().min(1).max(128),
  updatedAt: z.iso.datetime(),
  revision: z.int().positive(),
});
export const receiptStatusInput = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  status,
});
export const reversalInput = z
  .strictObject({
    receiptId: z.uuid(),
    source: normalizedIdentifierSchema,
    externalId: reference,
    amountMinor: minor.positive(),
    feeReturnedMinor: minor,
    taxReversedMinor: minor,
    discountReversedMinor: minor,
    occurredAt: z.iso.datetime({ offset: true }),
  })
  .refine((data) => data.taxReversedMinor <= data.amountMinor);
export const reversalDocument = z.object({
  siteId: z.string().min(1).max(255),
  contactId: z.uuid(),
  invoiceId: z.uuid(),
  receiptId: z.uuid(),
  source: normalizedIdentifierSchema,
  externalId: reference,
  amountMinor: minor.positive(),
  feeReturnedMinor: minor,
  taxReversedMinor: minor,
  discountReversedMinor: minor,
  occurredAt: z.iso.datetime({ offset: true }),
  requestHash: z.string().regex(/^[a-f0-9]{64}$/),
  createdBy: z.string().min(1).max(128),
  recordedAt: z.iso.datetime(),
});
function collection(name: string, label: string, texts: Array<string>, numbers: Array<string>) {
  return privateSystemCollection({
    name,
    label,
    titleField: "externalId",
    fields: [
      ...texts.map((name) => ({
        name,
        label: name,
        type: "text" as const,
        access: { read: [], write: [] },
      })),
      ...numbers.map((name) => ({
        name,
        label: name,
        type: "number" as const,
        access: { read: [], write: [] },
      })),
    ],
  });
}
export const receiptCollection = collection(
  "tancrm_receipt",
  "CRM private receipts",
  [
    "siteId",
    "contactId",
    "invoiceId",
    "source",
    "externalId",
    "currency",
    "occurredAt",
    "initialStatus",
    "status",
    "requestHash",
    "createdBy",
    "updatedBy",
    "updatedAt",
  ],
  ["amountMinor", "feeMinor", "taxMinor", "discountMinor", "revision"],
);
export const reversalCollection = collection(
  "tancrm_receipt_reversal",
  "CRM private receipt reversals",
  [
    "siteId",
    "contactId",
    "invoiceId",
    "receiptId",
    "source",
    "externalId",
    "occurredAt",
    "requestHash",
    "createdBy",
    "recordedAt",
  ],
  ["amountMinor", "feeReturnedMinor", "taxReversedMinor", "discountReversedMinor"],
);

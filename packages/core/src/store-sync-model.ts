import { z } from "zod";
import { invoiceCalculationInput } from "./invoice-calculation.ts";
import { opaqueReferenceSchema, privateSystemCollection } from "./incoming-model.ts";

const key = opaqueReferenceSchema(128);
const subject = key;
export const storeConnectionInput = z.strictObject({
  name: z.string().trim().min(1).max(120),
  evidence: key,
});
export const storeBindingInput = z.strictObject({
  subject,
  contactId: z.uuid(),
  evidence: key,
  attest: z.literal(true),
});
const storeAddress = z.strictObject({
  address1: z.string().trim().max(200).optional(),
  address2: z.string().trim().max(200).optional(),
  city: z.string().trim().max(120).optional(),
  county: z.string().trim().max(120).optional(),
  postcode: z.string().trim().max(40).optional(),
  country: z.string().trim().max(120).optional(),
});
export const storeMappingInput = z
  .strictObject({
    revision: z.int().nonnegative(),
    productEnabled: z.boolean(),
    couponEnabled: z.boolean(),
    createInvoice: z.boolean().default(false),
    copyBilling: z.boolean(),
    copyShipping: z.boolean(),
    productTags: z.record(key, z.uuid()),
    couponTags: z.record(key, z.uuid()),
  })
  .refine(
    (v) => Object.keys(v.productTags).length <= 500 && Object.keys(v.couponTags).length <= 500,
  );
export const defaultStoreMapping = {
  revision: 0,
  productEnabled: true,
  couponEnabled: true,
  createInvoice: false,
  copyBilling: false,
  copyShipping: false,
  productTags: {},
  couponTags: {},
};
// Only a host verifier with settlement authority may supply this cumulative evidence.
const storeSettlement = z.strictObject({
  externalId: key,
  amountMinor: z.int().positive().max(Number.MAX_SAFE_INTEGER),
  feeMinor: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  taxMinor: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  discountMinor: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  occurredAt: z.iso.datetime({ offset: true }),
  refunds: z
    .array(
      z.strictObject({
        externalId: key,
        amountMinor: z.int().positive().max(Number.MAX_SAFE_INTEGER),
        feeReturnedMinor: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
        taxReversedMinor: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
        discountReversedMinor: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
        occurredAt: z.iso.datetime({ offset: true }),
      }),
    )
    .max(100),
});
export const storeEventInput = z
  .strictObject({
    eventId: key,
    orderId: key,
    subject,
    additionalSubjects: z.array(subject).max(4).default([]),
    email: z.string().trim().toLowerCase().pipe(z.email()).optional(),
    version: z.int().positive(),
    lifecycle: z.enum(["active", "trash", "recover", "delete"]),
    status: z.enum(["pending", "processing", "completed", "cancelled", "refunded"]),
    currency: z.string().regex(/^[A-Z]{3}$/),
    totalMinor: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    refundedMinor: z.int().nonnegative().max(Number.MAX_SAFE_INTEGER),
    products: z.array(key).max(200).optional(),
    coupons: z.array(key).max(100).optional(),
    billingAddress: storeAddress.optional(),
    shippingAddress: storeAddress.optional(),
    invoicePricing: invoiceCalculationInput.optional(),
    settlements: z.array(storeSettlement).max(50).optional(),
  })
  .refine((e) => e.refundedMinor <= e.totalMinor, "Refund exceeds order total.")
  .superRefine((event, ctx) => {
    if (!event.settlements) {
      return;
    }
    const captures = new Set<string>();
    const refunds = new Set<string>();
    let captured = 0n,
      refunded = 0n;
    for (const settlement of event.settlements) {
      if (captures.has(settlement.externalId)) {
        ctx.addIssue({ code: "custom", message: "Duplicate capture." });
      }
      captures.add(settlement.externalId);
      captured += BigInt(settlement.amountMinor);
      let reversed = 0n,
        fees = 0n,
        taxes = 0n,
        discounts = 0n;
      if (
        settlement.feeMinor > settlement.amountMinor ||
        settlement.taxMinor > settlement.amountMinor
      ) {
        ctx.addIssue({ code: "custom", message: "Invalid capture breakdown." });
      }
      for (const refund of settlement.refunds) {
        if (
          refunds.has(refund.externalId) ||
          Date.parse(refund.occurredAt) < Date.parse(settlement.occurredAt)
        ) {
          ctx.addIssue({ code: "custom", message: "Invalid refund evidence." });
        }
        refunds.add(refund.externalId);
        reversed += BigInt(refund.amountMinor);
        fees += BigInt(refund.feeReturnedMinor);
        taxes += BigInt(refund.taxReversedMinor);
        discounts += BigInt(refund.discountReversedMinor);
        if (refund.taxReversedMinor > refund.amountMinor) {
          ctx.addIssue({ code: "custom", message: "Invalid refund tax." });
        }
      }
      if (
        fees > BigInt(settlement.feeMinor) ||
        taxes > BigInt(settlement.taxMinor) ||
        discounts > BigInt(settlement.discountMinor)
      ) {
        ctx.addIssue({ code: "custom", message: "Refund breakdown exceeds capture." });
      }
      if (reversed > BigInt(settlement.amountMinor)) {
        ctx.addIssue({ code: "custom", message: "Refund exceeds capture." });
      }
      refunded += reversed;
    }
    if (captured > BigInt(event.totalMinor) || refunded !== BigInt(event.refundedMinor)) {
      ctx.addIssue({ code: "custom", message: "Settlement totals do not match the order." });
    }
  });
export const storePageInput = z
  .strictObject({
    scanId: z.uuid(),
    cursor: key.nullable(),
    nextCursor: key.nullable(),
    events: z.array(storeEventInput).max(100),
  })
  .refine((p) => p.nextCursor === null || p.nextCursor !== p.cursor, "Cursor must advance.");
export const storeReviewInput = z.strictObject({
  eventId: key,
  contactId: z.uuid(),
  evidence: key,
  attest: z.literal(true),
});
export type StoreEvent = z.output<typeof storeEventInput>;

function collection(
  name: string,
  label: string,
  title: string,
  texts: Array<string>,
  json: Array<string> = [],
) {
  return privateSystemCollection({
    name,
    label,
    titleField: title,
    fields: [
      ...texts.map((name) => ({
        name,
        label: name,
        type: "text" as const,
        access: { read: [], write: [] },
      })),
      ...json.map((name) => ({
        name,
        label: name,
        type: "json" as const,
        access: { read: [], write: [] },
      })),
    ],
  });
}
export const storeConnectionCollection = collection(
  "tancrm_store_connection",
  "Store connections",
  "name",
  ["siteId", "name", "evidence", "state", "scanId", "cursor", "lastPageHash", "updatedBy"],
  ["mapping"],
);
export const storeOrderCollection = collection(
  "tancrm_store_order",
  "Store orders",
  "orderId",
  ["siteId", "connectionId", "orderId", "contactId", "lifecycle", "status", "currency"],
  ["snapshot"],
);
export const storeEventCollection = collection(
  "tancrm_store_event",
  "Store event receipts",
  "eventId",
  [
    "siteId",
    "connectionId",
    "eventId",
    "digest",
    "state",
    "reason",
    "contactId",
    "reviewedBy",
    "evidence",
  ],
  ["payload", "effect"],
);
export const storeBindingCollection = collection(
  "tancrm_store_binding",
  "Store identity evidence",
  "subject",
  ["siteId", "connectionId", "subject", "contactId", "evidence", "actor"],
);
export const storeCollections = [
  storeConnectionCollection.name,
  storeOrderCollection.name,
  storeEventCollection.name,
  storeBindingCollection.name,
];

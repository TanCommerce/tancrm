import { z } from "zod";
import { opaqueReferenceSchema, privateSystemCollection } from "./incoming-model.ts";

const currencies = new Set(Intl.supportedValuesOf("currency"));
const minor = z.int().nonnegative().max(Number.MAX_SAFE_INTEGER);
export const donationStatus = z.enum([
  "pending",
  "completed",
  "failed",
  "canceled",
  "partially-refunded",
  "refunded",
]);
export const donationInput = z
  .strictObject({
    contactId: z.uuid(),
    donationKey: opaqueReferenceSchema(128),
    eventKey: opaqueReferenceSchema(128),
    currency: z
      .string()
      .regex(/^[A-Z]{3}$/)
      .refine((v) => currencies.has(v)),
    amountMinor: minor.positive(),
    refundedMinor: minor,
    status: donationStatus,
    occurredAt: z.iso.datetime({ offset: true }),
  })
  .refine(
    (v) =>
      v.refundedMinor <= v.amountMinor &&
      (v.status === "refunded"
        ? v.refundedMinor === v.amountMinor
        : v.status === "partially-refunded"
          ? v.refundedMinor > 0 && v.refundedMinor < v.amountMinor
          : v.refundedMinor === 0),
  );
export const donationListInput = z.strictObject({
  contactId: z.uuid(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
const collection = (name: string, label: string, titleField: string, fields: Array<string>) =>
  privateSystemCollection({
    name,
    label,
    titleField,
    fields: fields.map((field) => ({
      name: field,
      label: field,
      type: "text" as const,
      access: { read: [], write: [] },
    })),
  });
export const donationCollection = collection("tancrm_donation", "CRM donations", "donationKey", [
  "siteId",
  "contactId",
  "donationKey",
  "currency",
  "amountMinor",
  "refundedMinor",
  "status",
  "occurredAt",
  "revision",
]);
export const donationEventCollection = collection(
  "tancrm_donation_event",
  "CRM donation events",
  "eventKey",
  [
    "siteId",
    "donationId",
    "eventKey",
    "payloadHash",
    "status",
    "refundedMinor",
    "occurredAt",
    "actor",
  ],
);
export const donationCollections = [donationCollection, donationEventCollection];

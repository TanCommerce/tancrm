import { z } from "zod";
import {
  normalizedIdentifierSchema,
  opaqueReferenceSchema,
  privateSystemCollection,
} from "./incoming-model.ts";

const subject = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((value) => {
    for (let i = 0; i < value.length; i++) {
      const code = value.charCodeAt(i);
      if (code < 32 || code === 127) {
        return false;
      }
    }
    return true;
  });
const body = z
  .string()
  .trim()
  .min(1)
  .refine((value) => new TextEncoder().encode(value).byteLength <= 32_768);
export const contactMailInput = z.strictObject({
  contactId: z.uuid(),
  contactRevision: z.int().positive(),
  requestKey: z.uuid(),
  kind: z.enum(["transactional", "marketing"]),
  purpose: normalizedIdentifierSchema,
  subject,
  body,
});
export const contactMailTemplateInput = contactMailInput
  .omit({ subject: true, body: true })
  .extend({
    templateRevision: z.int().nonnegative(),
    content: body,
  });
export const contactMailListInput = z.strictObject({
  contactId: z.uuid(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
export const contactMailDocument = contactMailInput.extend({
  siteId: z.string().min(1).max(255),
  transportId: opaqueReferenceSchema(128),
  templateRevision: z.int().nonnegative().optional(),
  templateRequestHash: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  createdBy: z.string().min(1).max(128),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  state: z.enum([
    "pending",
    "processing",
    "retry",
    "uncertain",
    "skipped",
    "failed",
    "accepted",
    "delivered",
  ]),
  attempts: z.int().nonnegative(),
  nextAttemptAt: z.iso.datetime().optional(),
  reason: z
    .enum([
      "recipient-changed",
      "suppressed",
      "consent-required",
      "sender-unavailable",
      "provider-unknown",
      "provider-retry",
      "provider-rejected",
      "attempt-limit",
    ])
    .optional(),
  receipt: opaqueReferenceSchema(128).optional(),
});
export const contactMailCollection = privateSystemCollection({
  name: "tancrm_contact_mail",
  label: "CRM contact mail effects",
  titleField: "contactId",
  fields: [
    ...[
      "siteId",
      "contactId",
      "requestKey",
      "kind",
      "purpose",
      "subject",
      "body",
      "transportId",
      "createdBy",
      "state",
      "reason",
      "receipt",
      "templateRequestHash",
    ].map((name) => ({
      name,
      label: name,
      type: name === "body" ? ("textarea" as const) : ("text" as const),
      access: { read: [], write: [] },
    })),
    ...["contactRevision", "attempts", "templateRevision"].map((name) => ({
      name,
      label: name,
      type: "number" as const,
      access: { read: [], write: [] },
    })),
    ...["createdAt", "updatedAt", "nextAttemptAt"].map((name) => ({
      name,
      label: name,
      type: "datetime" as const,
      access: { read: [], write: [] },
    })),
  ],
});

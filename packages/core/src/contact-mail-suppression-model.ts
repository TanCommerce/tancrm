import { z } from "zod";
import { opaqueReferenceSchema, privateSystemCollection } from "./incoming-model.ts";

export const suppressionGetInput = z.strictObject({ contactId: z.uuid() });
export const suppressionListInput = suppressionGetInput.extend({
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
export const suppressionSetInput = suppressionGetInput.extend({
  suppressed: z.boolean(),
  eventKey: opaqueReferenceSchema(128),
  evidenceRef: opaqueReferenceSchema(128),
  version: z.string().regex(/^[a-f0-9]{64}$/),
  reviewedInherited: z.array(z.uuid()).max(999),
});
export const suppressionEvent = z.strictObject({
  siteId: z.string().min(1).max(255),
  contactId: z.uuid(),
  eventKey: opaqueReferenceSchema(128),
  evidenceRef: opaqueReferenceSchema(128),
  suppressed: z.boolean(),
  revision: z.int().positive(),
  actor: z.string().min(1).max(128),
  recordedAt: z.iso.datetime(),
  reviewedInherited: z.array(z.uuid()).max(999),
  requestVersion: z.string().regex(/^[a-f0-9]{64}$/),
});
export const suppressionCollection = privateSystemCollection({
  name: "tancrm_contact_mail_suppression",
  label: "CRM contact mail suppression history",
  titleField: "contactId",
  fields: [
    ...["siteId", "contactId", "eventKey", "evidenceRef", "actor", "requestVersion"].map(
      (name) => ({
        name,
        label: name,
        type: "text" as const,
        required: true,
        access: { read: [], write: [] },
      }),
    ),
    {
      name: "suppressed",
      label: "Suppressed",
      type: "boolean",
      required: true,
      access: { read: [], write: [] },
    },
    {
      name: "revision",
      label: "Revision",
      type: "number",
      required: true,
      access: { read: [], write: [] },
    },
    {
      name: "recordedAt",
      label: "Recorded at",
      type: "datetime",
      required: true,
      access: { read: [], write: [] },
    },
    {
      name: "reviewedInherited",
      label: "Reviewed events",
      type: "json",
      required: true,
      access: { read: [], write: [] },
    },
  ],
});

import { z } from "zod";
import { opaqueReferenceSchema, privateSystemCollection } from "./incoming-model.ts";

export const mailOpenScope = z.strictObject({
  siteId: z.string().min(1).max(255),
  transportId: opaqueReferenceSchema(128),
});
export const verifiedMailOpen = z.strictObject({
  eventKey: opaqueReferenceSchema(128),
  receipt: opaqueReferenceSchema(128),
  observedAt: z.iso.datetime({ offset: true }),
  evidenceRef: opaqueReferenceSchema(128),
});
export const mailOpenDocument = verifiedMailOpen.extend({
  siteId: mailOpenScope.shape.siteId,
  transportId: mailOpenScope.shape.transportId,
  mailId: z.uuid(),
  contactId: z.uuid(),
  recordedAt: z.iso.datetime(),
});
export const mailOpenCollection = privateSystemCollection({
  name: "tancrm_mail_open_observation",
  label: "CRM mail open observations",
  titleField: "mailId",
  fields: [
    ...["siteId", "transportId", "mailId", "contactId", "eventKey", "receipt", "evidenceRef"].map(
      (name) => ({
        name,
        label: name,
        type: "text" as const,
        required: true,
        access: { read: [], write: [] },
      }),
    ),
    ...["observedAt", "recordedAt"].map((name) => ({
      name,
      label: name,
      type: "datetime" as const,
      required: true,
      access: { read: [], write: [] },
    })),
  ],
});

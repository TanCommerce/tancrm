import { z } from "zod";
import { privateSystemCollection, opaqueReferenceSchema } from "./incoming-model.ts";

export const csvSourceInput = z.strictObject({
  name: z.string().trim().min(1).max(120),
  evidence: opaqueReferenceSchema(128),
  attest: z.literal(true),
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
export const csvSourceCollection = collection("tancrm_csv_source", "CRM CSV sources", "name", [
  "siteId",
  "name",
  "evidence",
  "state",
  "createdAt",
  "createdBy",
  "revokedAt",
  "revokedBy",
  "revokedLinks",
  "retainedCreatedContacts",
]);
export const csvRowCollection = collection("tancrm_csv_row", "CRM CSV row receipts", "key", [
  "siteId",
  "sourceId",
  "key",
  "subject",
  "digest",
  "incomingId",
  "state",
  "contactId",
  "createdContact",
]);
export const csvImportCollections = [csvSourceCollection, csvRowCollection];

import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

export const mergePairInput = z.strictObject({ primaryId: z.uuid(), secondaryId: z.uuid() });
export const confirmMergeInput = mergePairInput.extend({
  primaryRevision: z.int().positive(),
  secondaryRevision: z.int().positive(),
  previewHash: z.string().regex(/^[a-f0-9]{64}$/),
});
export const mergeReceiptInput = z.strictObject({ secondaryId: z.uuid() });
const access = { read: [], write: [] } as const;
export const contactMergeCollection = privateSystemCollection({
  name: "tancrm_contact_merge",
  label: "CRM contact merge receipts",
  titleField: "primaryId",
  fields: [
    { name: "siteId", label: "Site", type: "text", access },
    { name: "primaryId", label: "Primary contact", type: "text", access },
    { name: "secondaryId", label: "Secondary contact", type: "text", access },
    { name: "receipt", label: "Merge receipt", type: "json", access },
  ],
});

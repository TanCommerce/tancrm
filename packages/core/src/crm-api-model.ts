import { privateSystemCollection } from "./incoming-model.ts";

export const apiReceiptCollection = privateSystemCollection({
  name: "tancrm_api_receipt",
  label: "CRM API idempotency receipts",
  titleField: "keyHash",
  fields: ["siteId", "keyId", "keyHash", "payloadHash", "contactId", "createdAt"].map((name) => ({
    name,
    label: name,
    type: "text" as const,
    access: { read: [], write: [] },
  })),
});

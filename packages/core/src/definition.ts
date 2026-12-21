import { defineCollection, definePluginDefinition } from "@tanstack/cms-core/definition";
import { companyCollections } from "./company-model.ts";
import { incomingCollections } from "./incoming-model.ts";

export const contactStatuses = ["lead", "customer"] as const;
const privateField = { read: [], write: [] };

export const contactCollection = defineCollection({
  name: "tancrm_contact",
  label: "CRM contacts",
  titleField: "name",
  system: true,
  access: { read: [], write: [], create: [], update: [], publish: [], delete: [] },
  hooks: {
    preValidate({ doc }) {
      if (doc.published || doc.publishAt || doc.unpublishAt)
        throw new Error("CRM contacts must remain private.");
    },
  },
  fields: [
    { name: "name", label: "Name", type: "text", required: true, access: privateField },
    {
      name: "email",
      label: "Primary email",
      type: "text",
      required: true,
      unique: true,
      access: privateField,
    },
    {
      name: "status",
      label: "Status",
      type: "select",
      required: true,
      options: [...contactStatuses],
      defaultValue: "lead",
      access: privateField,
    },
  ],
});
export const tancrmDefinition = definePluginDefinition({
  name: "tancrm",
  collections: [contactCollection, ...companyCollections, ...incomingCollections] as const,
});

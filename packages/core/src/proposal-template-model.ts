import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

export const proposalTemplate = z.strictObject({
  title: z.string().trim().min(1).max(200),
  content: z.string().trim().min(1).max(12_000),
  notes: z.string().trim().max(4000),
  currency: z
    .string()
    .regex(/^[A-Z]{3}$/)
    .refine((code) => Intl.supportedValuesOf("currency").includes(code)),
  valueMinor: z.int().nonnegative(),
  state: z.enum(["active", "archived"]),
});
export const proposalTemplateSave = z.union([
  z.strictObject({ key: z.uuid(), revision: z.literal(0), template: proposalTemplate }),
  z.strictObject({ id: z.uuid(), revision: z.int().positive(), template: proposalTemplate }),
]);
export const proposalTemplateRevision = z.strictObject({
  siteId: z.string().min(1).max(255),
  templateId: z.uuid(),
  revision: z.int().positive(),
  template: proposalTemplate,
  actor: z.string().min(1).max(128),
  recordedAt: z.iso.datetime(),
});
export const proposalTemplateCollection = privateSystemCollection({
  name: "tancrm_proposal_template",
  label: "CRM proposal template revisions",
  titleField: "templateId",
  fields: [
    ...["siteId", "templateId", "actor"].map((name) => ({
      name,
      label: name,
      type: "text" as const,
      access: { read: [], write: [] },
    })),
    { name: "revision", label: "Revision", type: "number", access: { read: [], write: [] } },
    { name: "template", label: "Template", type: "json", access: { read: [], write: [] } },
    { name: "recordedAt", label: "Recorded at", type: "datetime", access: { read: [], write: [] } },
  ],
});

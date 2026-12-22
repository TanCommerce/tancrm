import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";
import { eventTemplateSchema, mailEventSchema } from "./event-mail-renderer.ts";

export const eventTemplateSaveInput = z.strictObject({
  event: mailEventSchema,
  revision: z.int().nonnegative(),
  template: eventTemplateSchema,
});
export const eventTemplatePreviewInput = z.strictObject({
  event: mailEventSchema,
  template: eventTemplateSchema,
});
export const eventTemplateDocument = z.strictObject({
  siteId: z.string().min(1).max(255),
  event: mailEventSchema,
  revision: z.int().positive(),
  template: eventTemplateSchema,
  actor: z.string().min(1).max(128),
  recordedAt: z.iso.datetime(),
});
export const eventTemplateCollection = privateSystemCollection({
  name: "tancrm_event_mail_template",
  label: "CRM event mail template revisions",
  titleField: "event",
  fields: [
    ...["siteId", "event", "actor"].map((name) => ({
      name,
      label: name,
      type: "text" as const,
      required: true,
      access: { read: [], write: [] },
    })),
    {
      name: "revision",
      label: "Revision",
      type: "number",
      required: true,
      access: { read: [], write: [] },
    },
    {
      name: "template",
      label: "Template",
      type: "json",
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
  ],
});

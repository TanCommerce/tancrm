import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";
import { contactListColumns, contactListSort } from "./contact-list-model.ts";

export const statusKey = z.string().regex(/^[a-z][a-z0-9_-]{0,39}$/);
const statusDefinition = z.strictObject({
  key: statusKey,
  label: z.string().trim().min(1).max(80),
  active: z.boolean(),
});
export const statusSettingsInput = z
  .strictObject({
    statuses: z.array(statusDefinition).min(1).max(100),
    defaultStatus: statusKey,
    display: z.strictObject({ columns: contactListColumns, sort: contactListSort }).optional(),
    revision: z.int().nonnegative(),
  })
  .superRefine((settings, ctx) => {
    if (
      new Set(settings.statuses.map((s) => s.key)).size !== settings.statuses.length ||
      new Set(settings.statuses.map((s) => s.label.toLocaleLowerCase("en"))).size !==
        settings.statuses.length
    ) {
      ctx.addIssue({ code: "custom", message: "Status keys and labels must be unique." });
    }
    if (!settings.statuses.some((s) => s.key === settings.defaultStatus && s.active)) {
      ctx.addIssue({ code: "custom", message: "The default status must be active." });
    }
  });
export type StatusSettings = z.output<typeof statusSettingsInput>;
export const defaultStatuses = [
  { key: "lead", label: "Lead", active: true },
  { key: "customer", label: "Customer", active: true },
  { key: "refused", label: "Refused", active: true },
  { key: "cancelled-customer", label: "Cancelled by Customer", active: true },
  { key: "cancelled-pre-quote", label: "Cancelled by Us (Pre-Quote)", active: true },
  { key: "cancelled-post-quote", label: "Cancelled by Us (Post-Quote)", active: true },
] as const;
export const statusSettingsCollection = privateSystemCollection({
  name: "tancrm_status_settings",
  label: "CRM status settings",
  titleField: "siteId",
  fields: [
    { name: "siteId", label: "Site", type: "text", access: { read: [], write: [] } },
    { name: "settings", label: "Status settings", type: "json", access: { read: [], write: [] } },
    { name: "updatedBy", label: "Updated by", type: "text", access: { read: [], write: [] } },
  ],
});

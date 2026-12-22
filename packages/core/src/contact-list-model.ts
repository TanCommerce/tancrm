import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

export const contactListColumns = z
  .array(z.enum(["name", "email", "status"]))
  .min(1)
  .max(3)
  .refine((columns) => columns.includes("name") && new Set(columns).size === columns.length);
export const contactListSort = z.strictObject({
  field: z.enum(["id", "name", "email", "status"]),
  dir: z.enum(["asc", "desc"]),
});
export const contactListPreferencesInput = z.strictObject({
  columns: contactListColumns,
  sort: contactListSort,
  revision: z.int().nonnegative(),
});
const access = { read: [], write: [] } as const;
export const contactListPreferencesCollection = privateSystemCollection({
  name: "tancrm_contact_list_preferences",
  label: "CRM contact list preferences",
  titleField: "actorId",
  fields: [
    { name: "siteId", label: "Site", type: "text", access },
    { name: "actorId", label: "Staff", type: "text", access },
    { name: "columns", label: "Columns", type: "json", access },
    { name: "sort", label: "Sort", type: "json", access },
  ],
});

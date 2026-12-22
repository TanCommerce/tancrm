import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

export const tagLabel = z
  .string()
  .trim()
  .min(1)
  .max(80)
  .refine(
    (value) => !/[\p{Cc}\p{Cf}]/u.test(value),
    "Tag labels cannot contain control characters.",
  );
export const tagInput = z.strictObject({
  id: z.uuid().optional(),
  label: tagLabel,
  revision: z.int().nonnegative(),
  state: z.enum(["active", "archived"]).optional(),
});
export const membershipInput = z.strictObject({
  contactId: z.uuid(),
  revision: z.int().nonnegative(),
  tagIds: z
    .array(z.uuid())
    .max(100)
    .refine((ids) => new Set(ids).size === ids.length),
});
const privateField = { read: [], write: [] } as const;
export const tagCollection = privateSystemCollection({
  name: "tancrm_tag",
  label: "CRM tags",
  titleField: "label",
  fields: [
    { name: "siteId", label: "Site", type: "text", access: privateField },
    { name: "label", label: "Label", type: "text", access: privateField },
    { name: "normalized", label: "Normalized label", type: "text", access: privateField },
    { name: "state", label: "State", type: "text", access: privateField },
    { name: "updatedBy", label: "Updated by", type: "text", access: privateField },
  ],
});
export const tagMembershipCollection = privateSystemCollection({
  name: "tancrm_tag_membership",
  label: "CRM tag memberships",
  titleField: "contactId",
  fields: [
    { name: "siteId", label: "Site", type: "text", access: privateField },
    { name: "contactId", label: "Contact", type: "text", access: privateField },
    { name: "tagIds", label: "Tags", type: "json", access: privateField },
    { name: "updatedBy", label: "Updated by", type: "text", access: privateField },
  ],
});

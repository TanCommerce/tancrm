import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";
import { statusKey } from "./status-model.ts";

export const portalPolicyInput = z.strictObject({
  revision: z.int().nonnegative(),
  allowedStatuses: z
    .array(statusKey)
    .max(100)
    .refine((v) => new Set(v).size === v.length)
    .nullable(),
});
export const portalPolicyCollection = privateSystemCollection({
  name: "tancrm_portal_policy",
  label: "CRM portal access policy",
  titleField: "siteId",
  fields: [
    { name: "siteId", label: "Site", type: "text", access: { read: [], write: [] } },
    {
      name: "allowedStatuses",
      label: "Allowed statuses",
      type: "json",
      access: { read: [], write: [] },
    },
    { name: "updatedBy", label: "Updated by", type: "text", access: { read: [], write: [] } },
  ],
});

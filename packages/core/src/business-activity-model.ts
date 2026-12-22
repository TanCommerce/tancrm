import { privateSystemCollection } from "./incoming-model.ts";

export const businessActivityCollection = privateSystemCollection({
  name: "tancrm_business_activity",
  label: "CRM business activity",
  titleField: "type",
  fields: [
    "siteId",
    "target",
    "targetId",
    "targetType",
    "type",
    "sourceId",
    "revision",
    "actor",
    "occurredAt",
  ].map((name) => ({
    name,
    label: name,
    type: name === "target" ? ("json" as const) : ("text" as const),
    access: { read: [], write: [] },
  })),
});

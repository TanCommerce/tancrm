import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";
import { statusKey } from "./status-model.ts";

const text = z.string().trim().min(1).max(254);
const instant = z.iso.datetime({ offset: true });
const textCondition = z.strictObject({
  field: z.enum(["name", "email"]),
  operator: z.enum(["equal", "notEqual", "contains"]),
  value: text,
});
const statusCondition = z.strictObject({
  field: z.literal("status"),
  operator: z.enum(["equal", "notEqual"]),
  value: statusKey,
});
const tagCondition = z.strictObject({
  field: z.literal("tag"),
  operator: z.enum(["has", "lacks"]),
  value: z.uuid(),
});
const dateCondition = z
  .discriminatedUnion("operator", [
    z.strictObject({
      field: z.enum(["created", "lastContact"]),
      operator: z.enum(["before", "after", "onOrBefore", "onOrAfter"]),
      value: instant,
    }),
    z.strictObject({
      field: z.enum(["created", "lastContact"]),
      operator: z.literal("range"),
      value: instant,
      end: instant,
    }),
    z.strictObject({
      field: z.enum(["created", "lastContact"]),
      operator: z.enum(["missing", "present"]),
    }),
  ])
  .refine(
    (c) => c.operator !== "range" || Date.parse(c.value) < Date.parse(c.end),
    "Date range must end after it starts.",
  );
export const segmentDefinition = z.strictObject({
  mode: z.enum(["all", "any"]),
  conditions: z
    .array(z.union([textCondition, statusCondition, tagCondition, dateCondition]))
    .min(1)
    .max(20),
});
export const segmentSaveInput = segmentDefinition.extend({
  id: z.uuid().optional(),
  name: z.string().trim().min(1).max(120),
  revision: z.int().nonnegative(),
});
export const segmentPreviewInput = z.strictObject({
  definition: segmentDefinition,
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
export type SegmentDefinition = z.output<typeof segmentDefinition>;
export const segmentCollection = privateSystemCollection({
  name: "tancrm_contact_segment",
  label: "CRM contact segments",
  titleField: "name",
  fields: ["siteId", "name", "normalized", "definition", "updatedBy"].map((name) => ({
    name,
    label: name,
    type: name === "definition" ? ("json" as const) : ("text" as const),
    access: { read: [], write: [] },
  })),
});

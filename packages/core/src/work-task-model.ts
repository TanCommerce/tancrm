import { z } from "zod";
import { opaqueReferenceSchema, privateSystemCollection } from "./incoming-model.ts";

const instant = z.iso.datetime({ offset: true }).refine((s) => Number.isFinite(Date.parse(s)));
const zone = z
  .string()
  .min(1)
  .max(100)
  .refine((s) => {
    try {
      if (s !== "UTC" && !s.includes("/")) {
        return false;
      }
      new Intl.DateTimeFormat("en", { timeZone: s });
      return true;
    } catch {
      return false;
    }
  }, "Use an IANA time zone.");
export const taskTarget = z.strictObject({ type: z.enum(["contact", "company"]), id: z.uuid() });
const fields = {
  target: taskTarget,
  title: z.string().trim().min(1).max(255),
  description: z.string().trim().max(4000),
  startsAt: instant,
  endsAt: instant,
  timeZone: zone,
  assigneeRef: opaqueReferenceSchema(128).nullable(),
};
export const taskSaveInput = z.union([
  z.strictObject({ taskKey: z.uuid(), ...fields }),
  z.strictObject({
    id: z.uuid(),
    revision: z.int().positive(),
    ...fields,
    assigneeRef: fields.assigneeRef.optional(),
  }),
]);
export const taskCompleteInput = z.strictObject({ id: z.uuid(), revision: z.int().positive() });
export const taskListInput = z.strictObject({
  from: instant,
  to: instant,
  state: z.enum(["all", "open", "completed"]).default("all"),
  target: taskTarget.optional(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
export const workTaskCollection = privateSystemCollection({
  name: "tancrm_work_task",
  label: "CRM work tasks",
  titleField: "title",
  fields: [
    "siteId",
    "target",
    "title",
    "description",
    "startsAt",
    "endsAt",
    "timeZone",
    "assigneeId",
    "state",
    "taskKey",
    "creationHash",
    "createdBy",
    "updatedBy",
    "completedBy",
    "completedAt",
  ].map((name) => ({
    name,
    label: name,
    type:
      name === "target"
        ? ("json" as const)
        : name === "description"
          ? ("textarea" as const)
          : ("text" as const),
    access: { read: [], write: [] },
  })),
});

import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

export const reminderScheduleInput = z.strictObject({
  taskId: z.uuid(),
  taskRevision: z.int().positive(),
  dueAt: z.iso.datetime({ offset: true }).refine((s) => Number.isFinite(Date.parse(s))),
});
export const reminderListInput = z.strictObject({ taskId: z.uuid() });
export const reminderStates = [
  "pending",
  "processing",
  "retry",
  "uncertain",
  "accepted",
  "delivered",
  "failed",
  "skipped",
] as const;
export const reminderDocument = z.object({
  siteId: z.string(),
  taskId: z.uuid(),
  taskRevision: z.int().positive(),
  assigneeId: z.string(),
  dueAt: z.iso.datetime(),
  state: z.enum(reminderStates),
  attempts: z.int().nonnegative(),
  createdBy: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  receipt: z.string().optional(),
  reason: z.string().optional(),
  nextAttemptAt: z.iso.datetime().optional(),
});
export const taskReminderCollection = privateSystemCollection({
  name: "tancrm_task_reminder",
  label: "CRM task reminders",
  titleField: "taskId",
  fields: [
    "siteId",
    "taskId",
    "taskRevision",
    "assigneeId",
    "dueAt",
    "state",
    "attempts",
    "createdBy",
    "createdAt",
    "updatedAt",
    "receipt",
    "reason",
    "nextAttemptAt",
  ].map((name) => ({
    name,
    label: name,
    type: "text" as const,
    access: { read: [], write: [] },
  })),
});

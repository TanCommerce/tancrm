import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

const label = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .refine((s) => !/[\p{Cc}\p{Cf}]/u.test(s));
export const leadFormInput = z.strictObject({
  id: z.uuid(),
  revision: z.int().nonnegative(),
  title: z.string().trim().min(1).max(200),
  introduction: z.string().trim().max(1000),
  nameLabel: label,
  emailLabel: label,
  messageLabel: label,
  enabled: z.boolean(),
});
export const leadSubmission = z.strictObject({
  submissionKey: z.uuid(),
  name: z
    .string()
    .trim()
    .min(1)
    .max(120)
    .refine((s) => !/[\p{Cc}\p{Cf}]/u.test(s)),
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  message: z
    .string()
    .trim()
    .min(1)
    .max(3000)
    .refine(
      (s) =>
        new TextEncoder().encode(s).byteLength <= 3500 &&
        Array.from(s).every((c) => {
          const n = c.codePointAt(0)!;
          return n === 9 || n === 10 || n === 13 || (n >= 32 && (n < 127 || n > 159));
        }),
    ),
  website: z.literal(""),
});
export const leadFormDocument = leadFormInput.omit({ id: true, revision: true }).extend({
  siteId: z.string(),
  createdBy: z.string(),
  updatedBy: z.string(),
  createdAt: z.iso.datetime(),
  updatedAt: z.iso.datetime(),
  _revision: z.int().positive(),
});
export const leadFormCollection = privateSystemCollection({
  name: "tancrm_lead_form",
  label: "CRM lead forms",
  titleField: "title",
  fields: [
    "siteId",
    "title",
    "introduction",
    "nameLabel",
    "emailLabel",
    "messageLabel",
    "enabled",
    "createdBy",
    "updatedBy",
    "createdAt",
    "updatedAt",
  ].map((name) => ({
    name,
    label: name,
    type: name === "enabled" ? ("boolean" as const) : ("text" as const),
    access: { read: [], write: [] },
  })),
});

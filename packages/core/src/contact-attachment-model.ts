import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

export const maxAttachmentBytes = 2 * 1024 * 1024;
export const attachmentType = z.enum(["application/pdf", "image/png", "image/jpeg", "text/plain"]);
export const attachmentFilename = z
  .string()
  .trim()
  .min(1)
  .max(160)
  .refine(
    (name) =>
      !/[\\/<>:"|?*\p{Cc}\p{Cf}]/u.test(name) &&
      !name.startsWith(".") &&
      !name.endsWith(".") &&
      !/^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(name),
    "Use a safe filename.",
  );
export const attachmentInput = z.strictObject({
  contactId: z.uuid(),
  uploadKey: z.uuid(),
  filename: attachmentFilename,
  contentType: attachmentType,
  data: z
    .string()
    .min(1)
    .max(Math.ceil(maxAttachmentBytes / 3) * 4),
});
export const attachmentGetInput = z.strictObject({ contactId: z.uuid(), id: z.uuid() });
export const attachmentListInput = z.strictObject({
  contactId: z.uuid(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
const fields = (names: Array<string>) =>
  names.map((name) => ({
    name,
    label: name,
    type: name === "data" ? ("textarea" as const) : ("text" as const),
    access: { read: [], write: [] },
  }));
export const attachmentCollection = privateSystemCollection({
  name: "tancrm_contact_attachment",
  label: "CRM contact attachments",
  titleField: "filename",
  fields: fields([
    "siteId",
    "contactId",
    "uploadKey",
    "filename",
    "contentType",
    "size",
    "checksum",
    "actor",
    "createdAt",
  ]),
});
export const attachmentBlobCollection = privateSystemCollection({
  name: "tancrm_contact_attachment_blob",
  label: "CRM attachment content",
  titleField: "attachmentId",
  fields: fields(["siteId", "attachmentId", "data"]),
});

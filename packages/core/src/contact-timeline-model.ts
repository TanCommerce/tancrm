import { z } from "zod";
import { privateSystemCollection } from "./incoming-model.ts";

export const noteInput = z.strictObject({
  contactId: z.uuid(),
  noteKey: z.uuid(),
  body: z.string().trim().min(1).max(4000),
});
export const timelineInput = z.strictObject({
  contactId: z.uuid(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
export const noteDocument = noteInput.extend({
  siteId: z.string().min(1),
  actor: z.string().min(1).max(128),
  occurredAt: z.iso.datetime(),
});
export const contactNoteCollection = privateSystemCollection({
  name: "tancrm_contact_note",
  label: "CRM contact notes",
  titleField: "contactId",
  fields: ["siteId", "contactId", "noteKey", "body", "actor", "occurredAt"].map((name) => ({
    name,
    label: name,
    type: name === "body" ? ("textarea" as const) : ("text" as const),
    access: { read: [], write: [] },
  })),
});

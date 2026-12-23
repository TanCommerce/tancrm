import { CmsError } from "@tanstack/cms-core";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { businessActivityCollection } from "./business-activity-model.ts";
export { businessActivityCollection } from "./business-activity-model.ts";

const eventTypes = [
  "contact-created",
  "contact-status-changed",
  "company-created",
  "task-created",
  "task-completed",
  "quote-issued",
  "quote-accepted",
  "invoice-issued",
  "invoice-source-state-changed",
  "receipt-recorded",
  "receipt-status-changed",
  "receipt-reversed",
] as const;
const eventSchema = z
  .object({
    siteId: z.string().min(1),
    target: z.strictObject({ type: z.enum(["contact", "company"]), id: z.uuid() }),
    type: z.enum(eventTypes),
    sourceId: z.uuid(),
    revision: z.int().positive(),
    actor: z.string().min(1).max(128),
    occurredAt: z.iso.datetime(),
  })
  .refine(
    (event) =>
      event.type.startsWith("contact-")
        ? event.target.type === "contact"
        : event.type.startsWith("company-")
          ? event.target.type === "company"
          : true,
    "Event target does not match its type.",
  );

const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});

async function eventId(event: z.output<typeof eventSchema>) {
  const key = JSON.stringify([event.siteId, event.type, event.sourceId, event.revision]);
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)),
  );
  const bytes = digest.slice(0, 16);
  bytes[6] = (bytes[6]! & 15) | 128;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}

/** The producer holds the business activity collection lock in its source transaction. */
export async function appendBusinessActivity(tx: StorageOps, input: z.input<typeof eventSchema>) {
  const event = eventSchema.parse(input);
  const id = await eventId(event);
  const existing = await tx.getDocument(businessActivityCollection.name, id);
  if (existing) {
    const prior = eventSchema.parse(existing.doc);
    if (JSON.stringify(prior) !== JSON.stringify(event)) {
      throw new CmsError("Business event conflicts with recorded activity.", "CONFLICT");
    }
    return id;
  }
  await tx.putDocument(
    {
      collection: businessActivityCollection.name,
      id,
      doc: { ...event, targetId: event.target.id, targetType: event.target.type },
      updatedAt: event.occurredAt,
    },
    index(id),
  );
  return id;
}

export function businessActivityView(id: string, doc: Record<string, unknown>) {
  const event = eventSchema.parse(doc);
  const summaries: Record<(typeof eventTypes)[number], string> = {
    "contact-created": "Contact created",
    "contact-status-changed": "Contact status changed",
    "company-created": "Company created",
    "task-created": "Task created",
    "task-completed": "Task completed",
    "quote-issued": "Proposal issued",
    "quote-accepted": "Proposal accepted",
    "invoice-issued": "Invoice issued",
    "invoice-source-state-changed": "Store invoice lifecycle changed",
    "receipt-recorded": "Receipt recorded",
    "receipt-status-changed": "Receipt status changed",
    "receipt-reversed": "Receipt reversed",
  };
  return { id, ...event, body: summaries[event.type] };
}

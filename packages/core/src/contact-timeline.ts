import { businessActivityCollection, businessActivityView } from "./business-activity.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { contactMergeCollection } from "./contact-merge-model.ts";
import { activityCollection, activitySchema } from "./incoming-model.ts";
import {
  contactNoteCollection,
  noteDocument,
  noteInput,
  timelineInput,
} from "./contact-timeline-model.ts";

const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const notFound = () => new CmsError("Contact not found.", "NOT_FOUND");
async function requireContact(tx: StorageOps, site: string, id: string) {
  const row = await tx.getDocument(contactCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw notFound();
  }
}
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Timeline requires writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Timeline locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      contactMergeCollection.name,
      contactNoteCollection.name,
      businessActivityCollection.name,
      activityCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function rows(
  tx: StorageOps,
  collections: Array<string>,
  where: NonNullable<Parameters<StorageOps["queryDocuments"]>[0]["where"]>,
) {
  const result: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections,
      where,
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    result.push(...page.items);
    if (page.items.length < 1000) {
      return result;
    }
  }
}
function noteView(id: string, doc: Record<string, unknown>) {
  const note = noteDocument.parse(doc);
  return {
    id,
    kind: "note" as const,
    contactId: note.contactId,
    body: note.body,
    actor: note.actor,
    occurredAt: note.occurredAt,
  };
}
export async function createContactNote(
  site: string,
  actor: string,
  input: z.output<typeof noteInput>,
) {
  const data = noteInput.parse(input);
  return transaction(async (tx) => {
    await requireContact(tx, site, data.contactId);
    const existing = await rows(
      tx,
      [contactNoteCollection.name],
      [
        { field: "siteId", value: site, scalar: true },
        { field: "contactId", value: data.contactId, scalar: true },
        { field: "noteKey", value: data.noteKey, scalar: true },
      ],
    );
    if (existing.length > 1) {
      throw new CmsError("Note history is conflicting.", "CONFLICT");
    }
    if (existing[0]) {
      const prior = noteDocument.parse(existing[0].doc);
      if (prior.body !== data.body || prior.actor !== actor) {
        throw new CmsError("Note key was already used.", "CONFLICT");
      }
      return noteView(existing[0].id, existing[0].doc);
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const doc = noteDocument.parse({ ...data, siteId: site, actor, occurredAt: now });
    await tx.putDocument(
      { collection: contactNoteCollection.name, id, doc, updatedAt: now },
      index(id),
    );
    return noteView(id, doc);
  });
}
export async function getContactTimeline(site: string, input: z.input<typeof timelineInput>) {
  const data = timelineInput.parse(input);
  return transaction(async (tx) => {
    await requireContact(tx, site, data.contactId);
    const ids = new Set([data.contactId]);
    const queue = [data.contactId];
    while (queue.length) {
      const primary = queue.shift()!;
      const links = await rows(
        tx,
        [contactMergeCollection.name],
        [
          { field: "siteId", value: site, scalar: true },
          { field: "primaryId", value: primary, scalar: true },
        ],
      );
      for (const link of links) {
        const source = z.uuid().parse(link.doc.secondaryId);
        if (ids.has(source) || ids.size >= 1000) {
          throw new CmsError("Merged history needs review.", "CONFLICT");
        }
        const contact = await tx.getDocument(contactCollection.name, source);
        if (!contact || contact.doc.siteId !== site) {
          throw new CmsError("Merged history needs review.", "CONFLICT");
        }
        ids.add(source);
        queue.push(source);
      }
    }
    const records = await rows(
      tx,
      [contactNoteCollection.name, activityCollection.name],
      [
        { field: "siteId", value: site, scalar: true },
        { or: [...ids].map((id) => ({ field: "contactId", value: id, scalar: true })) },
      ],
    );
    const business = await rows(
      tx,
      [businessActivityCollection.name],
      [
        { field: "siteId", value: site, scalar: true },
        { field: "targetType", value: "contact", scalar: true },
        { or: [...ids].map((id) => ({ field: "targetId", value: id, scalar: true })) },
      ],
    );
    const items = [...records, ...business]
      .map((row) => {
        if (row.collection === businessActivityCollection.name) {
          const event = businessActivityView(row.id, row.doc);
          return {
            id: row.id,
            kind: "business" as const,
            contactId: event.target.id,
            body: event.body,
            actor: event.actor,
            eventType: event.type,
            occurredAt: event.occurredAt,
          };
        }
        if (row.collection === contactNoteCollection.name) {
          return noteView(row.id, row.doc);
        }
        const activity = activitySchema.parse({ ...row.doc, id: row.id });
        return {
          id: row.id,
          kind: "activity" as const,
          contactId: activity.contactId,
          body: activity.summary,
          occurredAt: activity.occurredAt,
          sourceId: activity.sourceId,
          activityKind: activity.activityKind,
        };
      })
      .sort(
        (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || a.id.localeCompare(b.id),
      );
    return {
      items: items.slice(data.offset, data.offset + data.limit),
      hasMore: items.length > data.offset + data.limit,
    };
  });
}

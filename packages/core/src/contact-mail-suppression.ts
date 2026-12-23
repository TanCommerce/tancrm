import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { contactMergeCollection } from "./contact-merge-model.ts";
import {
  suppressionCollection,
  suppressionEvent,
  suppressionGetInput,
  suppressionListInput,
  suppressionSetInput,
} from "./contact-mail-suppression-model.ts";

const conflict = () =>
  new CmsError("Mail preferences changed or need review. Reload before continuing.", "CONFLICT");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Mail preferences require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Mail preference locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      contactMergeCollection.name,
      suppressionCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function rows(
  tx: StorageOps,
  collection: string,
  site: string,
  field: string,
  value: string,
) {
  const items: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field, value, scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      limit: 1000,
      offset,
    });
    items.push(...page.items);
    if (page.items.length < 1000) {
      return items;
    }
  }
}
async function snapshot(tx: StorageOps, site: string, contactId: string) {
  const contact = await tx.getDocument(contactCollection.name, contactId);
  if (!contact || contact.deletedAt || contact.doc.siteId !== site) {
    throw new CmsError("Contact not found.", "NOT_FOUND");
  }
  const ids = new Set([contactId]);
  const queue = [contactId];
  const latest = new Map<string, { id: string; event: z.output<typeof suppressionEvent> }>();
  while (queue.length) {
    const id = queue.shift()!;
    const events = await rows(tx, suppressionCollection.name, site, "contactId", id);
    for (const row of events) {
      const event = suppressionEvent.parse(row.doc);
      const prior = latest.get(id);
      if (prior?.event.revision === event.revision) {
        throw conflict();
      }
      if (!prior || event.revision > prior.event.revision) {
        latest.set(id, { id: row.id, event });
      }
    }
    for (const link of await rows(tx, contactMergeCollection.name, site, "primaryId", id)) {
      const source = z.uuid().parse(link.doc.secondaryId);
      if (ids.has(source) || ids.size >= 1000) {
        throw conflict();
      }
      const record = await tx.getDocument(contactCollection.name, source);
      if (!record || record.doc.siteId !== site) {
        throw conflict();
      }
      ids.add(source);
      queue.push(source);
    }
  }
  const own = latest.get(contactId);
  const resolved = new Set(own && !own.event.suppressed ? own.event.reviewedInherited : []);
  const inherited = [...latest.entries()]
    .filter(([id, value]) => id !== contactId && value.event.suppressed && !resolved.has(value.id))
    .map(([, value]) => value.id)
    .sort();
  const material = JSON.stringify([
    site,
    contactId,
    [...ids].sort(),
    [...latest.keys()].sort().map((id) => [id, latest.get(id)!.id]),
  ]);
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(material));
  const version = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return {
    suppressed: Boolean(own?.event.suppressed || inherited.length),
    revision: own?.event.revision ?? 0,
    inherited,
    version,
  };
}
export async function getContactMailSuppression(
  site: string,
  input: z.input<typeof suppressionGetInput>,
) {
  const { contactId } = suppressionGetInput.parse(input);
  return transaction((tx) => snapshot(tx, site, contactId));
}
export async function setContactMailSuppression(
  site: string,
  actor: string,
  input: z.input<typeof suppressionSetInput>,
) {
  const data = suppressionSetInput.parse(input);
  return transaction(async (tx) => {
    const current = await snapshot(tx, site, data.contactId);
    const existing = await rows(tx, suppressionCollection.name, site, "eventKey", data.eventKey);
    if (existing.length > 1) {
      throw conflict();
    }
    if (existing[0]) {
      const prior = suppressionEvent.parse(existing[0].doc);
      if (
        prior.contactId !== data.contactId ||
        prior.actor !== actor ||
        prior.suppressed !== data.suppressed ||
        prior.evidenceRef !== data.evidenceRef ||
        prior.requestVersion !== data.version ||
        JSON.stringify(prior.reviewedInherited) !==
          JSON.stringify([...data.reviewedInherited].sort())
      ) {
        throw conflict();
      }
      return current;
    }
    const reviewed = [...data.reviewedInherited].sort();
    if (
      current.version !== data.version ||
      current.suppressed === data.suppressed ||
      JSON.stringify(reviewed) !== JSON.stringify(data.suppressed ? [] : current.inherited)
    ) {
      throw conflict();
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const doc = suppressionEvent.parse({
      siteId: site,
      contactId: data.contactId,
      eventKey: data.eventKey,
      evidenceRef: data.evidenceRef,
      suppressed: data.suppressed,
      revision: current.revision + 1,
      actor,
      recordedAt: now,
      reviewedInherited: reviewed,
      requestVersion: data.version,
    });
    await tx.putDocument(
      { collection: suppressionCollection.name, id, doc, updatedAt: now },
      index(id),
    );
    return snapshot(tx, site, data.contactId);
  });
}

export async function listContactMailSuppression(
  site: string,
  input: z.input<typeof suppressionListInput>,
) {
  const data = suppressionListInput.parse(input);
  return transaction(async (tx) => {
    await snapshot(tx, site, data.contactId);
    const events = (await rows(tx, suppressionCollection.name, site, "contactId", data.contactId))
      .map((row) => ({ id: row.id, ...suppressionEvent.parse(row.doc) }))
      .sort((a, b) => b.revision - a.revision);
    return {
      items: events.slice(data.offset, data.offset + data.limit),
      hasMore: events.length > data.offset + data.limit,
    };
  });
}

/** Caller must hold the contact, merge and suppression collection locks. */
export const getContactMailSuppressionInTransaction = snapshot;

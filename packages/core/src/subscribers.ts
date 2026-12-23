import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { suppressionCollection } from "./contact-mail-suppression-model.ts";
import { getContactMailSuppressionInTransaction } from "./contact-mail-suppression.ts";
import { contactCollection } from "./definition.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { assertFeatureEnabled } from "./feature-controls.ts";
import {
  marketingConsentCollection,
  marketingConsentEventSchema,
  normalizedIdentifierSchema,
  opaqueReferenceSchema,
} from "./incoming-model.ts";
import { recordMarketingConsent } from "./incoming.ts";
import { consentEmail, effectiveEmailConsent } from "./consent-address.ts";
import { segmentCollection, segmentDefinition } from "./contact-segment-model.ts";
import { previewSegment, segmentDataCollections } from "./contact-segments.ts";
import { encodeCsv } from "./contact-csv.ts";

export const subscriberDataCollections = [
  ...new Set([
    ...segmentDataCollections,
    marketingConsentCollection.name,
    suppressionCollection.name,
    featureControlsCollection.name,
  ]),
];
export const subscriberQuery = z.strictObject({
  purpose: normalizedIdentifierSchema,
  segmentId: z.uuid().optional(),
  offset: z.int().min(0).max(10_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
export const subscriberExport = subscriberQuery.pick({ purpose: true, segmentId: true });
export const subscriberConsent = z
  .strictObject({
    contactId: z.uuid(),
    email: consentEmail.optional(),
    eventKey: opaqueReferenceSchema(128),
    purpose: normalizedIdentifierSchema,
    channel: z.literal("email"),
    decision: z.enum(["granted", "declined", "withdrawn"]),
    occurredAt: z.iso.datetime({ offset: true }),
    evidenceRef: opaqueReferenceSchema(128),
  })
  .refine(
    (v) => v.decision !== "granted" || Boolean(v.email),
    "An email grant needs its evidence address.",
  );
async function transaction<T>(site: string, fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Subscriber workflow requires atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Subscriber locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of subscriberDataCollections.toSorted()) {
      await tx.lockCollection(name);
    }
    await assertFeatureEnabled(site, "mailpoet", tx);
    return fn(tx);
  });
}
async function evaluate(tx: StorageOps, site: string, input: z.output<typeof subscriberExport>) {
  let definition: z.infer<typeof segmentDefinition> | undefined;
  if (input.segmentId) {
    const row = await tx.getDocument(segmentCollection.name, input.segmentId);
    if (!row || row.deletedAt || row.doc.siteId !== site) {
      throw new CmsError("Segment not found.", "NOT_FOUND");
    }
    definition = segmentDefinition.parse(row.doc.definition);
  }
  let members: Set<string> | undefined;
  if (definition) {
    members = new Set();
    for (let offset = 0; ; offset += 100) {
      const page = await previewSegment(site, definition, { offset, limit: 100 }, tx);
      for (const item of page.items) {
        members.add(item.id);
      }
      if (!page.hasMore) {
        break;
      }
      if (members.size >= 10_000) {
        throw new CmsError("Subscriber segment exceeds the supported limit.", "CONFLICT");
      }
    }
  }
  const grouped = new Map<string, Array<z.infer<typeof marketingConsentEventSchema>>>();
  let count = 0;
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [marketingConsentCollection.name],
      where: [{ field: "siteId", value: site, scalar: true }],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    for (const row of page.items) {
      const event = marketingConsentEventSchema.parse({ ...row.doc, id: row.id });
      if (
        event.channel !== "email" ||
        event.purpose !== input.purpose ||
        (members && !members.has(event.contactId))
      ) {
        continue;
      }
      const prior = grouped.get(event.contactId) ?? [];
      prior.push(event);
      grouped.set(event.contactId, prior);
    }
    count += page.items.length;
    if (count > 10_000) {
      throw new CmsError("Subscriber history exceeds the supported limit.", "CONFLICT");
    }
    if (page.items.length < 1000) {
      break;
    }
  }
  const now = new Date().toISOString();
  const result: Array<{ id: string; name: string; email: string; status: string }> = [];
  for (const [id, events] of grouped) {
    const contact = await tx.getDocument(contactCollection.name, id);
    if (
      !contact ||
      contact.deletedAt ||
      contact.doc.deletedAt ||
      contact.doc.siteId !== site ||
      typeof contact.doc.email !== "string" ||
      typeof contact.doc.name !== "string" ||
      typeof contact.doc.status !== "string"
    ) {
      continue;
    }
    if (
      !(await getContactMailSuppressionInTransaction(tx, site, id)).suppressed &&
      effectiveEmailConsent(events, site, id, contact.doc.email, input.purpose, now)
    ) {
      result.push({
        id,
        name: contact.doc.name,
        email: contact.doc.email,
        status: contact.doc.status,
      });
    }
  }
  return result.sort((a, b) => a.name.localeCompare(b.name, "en-US") || a.id.localeCompare(b.id));
}
export async function getSubscribers(site: string, input: z.input<typeof subscriberQuery>) {
  const { offset, limit, ...filter } = subscriberQuery.parse(input);
  return transaction(site, async (tx) => {
    const all = await evaluate(tx, site, filter);
    return {
      items: all.slice(offset, offset + limit),
      hasMore: all.length > offset + limit,
      total: all.length,
    };
  });
}
export async function exportSubscribers(site: string, input: z.input<typeof subscriberExport>) {
  const filter = subscriberExport.parse(input);
  return transaction(site, async (tx) => {
    const all = await evaluate(tx, site, filter);
    if (all.length > 5000) {
      throw new CmsError("Subscriber export exceeds the supported limit.", "CONFLICT");
    }
    return {
      count: all.length,
      csv: encodeCsv(
        ["name", "email", "status"],
        all.map((r) => [r.name, r.email, r.status]),
      ),
    };
  });
}
export async function recordSubscriberConsent(
  site: string,
  actor: string,
  input: z.input<typeof subscriberConsent>,
) {
  const data = subscriberConsent.parse(input);
  return transaction(site, (tx) => recordMarketingConsent(site, actor, data, tx));
}

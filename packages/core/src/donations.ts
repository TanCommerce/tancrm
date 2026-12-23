import { createHash } from "node:crypto";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps, DocumentRecord } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { assertFeatureEnabled } from "./feature-controls.ts";
import {
  donationCollection,
  donationEventCollection,
  donationInput,
  donationListInput,
  donationStatus,
} from "./donation-model.ts";

const index = (id: string) => ({
  published: false,
  locale: "en",
  title: id,
  slug: null,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const conflict = () => new CmsError("Donation event conflicts with its history.", "CONFLICT");
const missing = () => new CmsError("Donor or donation not found.", "NOT_FOUND");
async function transaction<T>(site: string, fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError("Donations require atomic Postgres storage.", "STORAGE_CAPABILITY_MISSING");
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Donation locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      featureControlsCollection.name,
      donationCollection.name,
      donationEventCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    await assertFeatureEnabled(site, "givewp", tx);
    return fn(tx);
  });
}
async function find(
  tx: StorageOps,
  collection: string,
  site: string,
  field: string,
  value: string,
) {
  const page = await tx.queryDocuments({
    collections: [collection],
    where: [
      { field: "siteId", value: site, scalar: true },
      { field, value, scalar: true },
    ],
    limit: 2,
  });
  if (page.items.length > 1) {
    throw conflict();
  }
  return page.items[0];
}
async function put(tx: StorageOps, collection: string, id: string, doc: DocumentRecord["doc"]) {
  await tx.putDocument({ collection, id, doc, updatedAt: new Date().toISOString() }, index(id));
}
const viewSchema = z.object({
  siteId: z.string(),
  contactId: z.uuid(),
  donationKey: z.string(),
  currency: z.string(),
  amountMinor: z.int().positive(),
  refundedMinor: z.int().nonnegative(),
  status: donationStatus,
  occurredAt: z.iso.datetime({ offset: true }),
  revision: z.int().positive(),
});
export async function recordDonation(
  site: string,
  actor: string,
  input: z.input<typeof donationInput>,
) {
  const data = donationInput.parse(input);
  z.string().min(1).max(128).parse(actor);
  const payloadHash = createHash("sha256").update(JSON.stringify(data)).digest("hex");
  return transaction(site, async (tx) => {
    const event = await find(tx, donationEventCollection.name, site, "eventKey", data.eventKey);
    if (event) {
      if (event.doc.payloadHash !== payloadHash) {
        throw conflict();
      }
      const prior = await tx.getDocument(
        donationCollection.name,
        z.uuid().parse(event.doc.donationId),
      );
      if (!prior || prior.doc.siteId !== site) {
        throw conflict();
      }
      return { id: prior.id, ...viewSchema.parse(prior.doc), replayed: true };
    }
    const existing = await find(tx, donationCollection.name, site, "donationKey", data.donationKey);
    const contact = await tx.getDocument(contactCollection.name, data.contactId);
    if (
      !contact ||
      contact.doc.siteId !== site ||
      (!existing && (contact.deletedAt || contact.doc.deletedAt))
    ) {
      throw missing();
    }
    const prior = existing ? viewSchema.parse(existing.doc) : undefined;
    if (prior) {
      if (
        prior.contactId !== data.contactId ||
        prior.currency !== data.currency ||
        prior.amountMinor !== data.amountMinor ||
        Date.parse(data.occurredAt) <= Date.parse(prior.occurredAt)
      ) {
        throw conflict();
      }
      const allowed =
        prior.status === "pending"
          ? ["pending", "completed", "failed", "canceled"]
          : prior.status === "completed"
            ? ["completed", "partially-refunded", "refunded"]
            : prior.status === "partially-refunded"
              ? ["partially-refunded", "refunded"]
              : [prior.status];
      if (
        !allowed.includes(data.status) ||
        data.refundedMinor < prior.refundedMinor ||
        (data.status === "partially-refunded" && data.refundedMinor <= prior.refundedMinor)
      ) {
        throw conflict();
      }
    } else if (data.status === "partially-refunded" || data.status === "refunded") {
      throw conflict();
    }
    const id = existing?.id ?? crypto.randomUUID();
    const { eventKey: _event, ...fields } = data;
    const doc = { siteId: site, ...fields, revision: (prior?.revision ?? 0) + 1 };
    await put(tx, donationCollection.name, id, doc);
    await put(tx, donationEventCollection.name, crypto.randomUUID(), {
      siteId: site,
      donationId: id,
      eventKey: data.eventKey,
      payloadHash,
      status: data.status,
      refundedMinor: data.refundedMinor,
      occurredAt: data.occurredAt,
      actor,
    });
    return { id, ...doc, replayed: false };
  });
}
export async function listDonations(site: string, input: z.input<typeof donationListInput>) {
  const { contactId, offset, limit } = donationListInput.parse(input);
  return transaction(site, async (tx) => {
    const contact = await tx.getDocument(contactCollection.name, contactId);
    if (!contact || contact.deletedAt || contact.doc.siteId !== site) {
      throw missing();
    }
    const page = await tx.queryDocuments({
      collections: [donationCollection.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "contactId", value: contactId, scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: limit + 1,
    });
    return {
      items: page.items.slice(0, limit).map((r) => ({ id: r.id, ...viewSchema.parse(r.doc) })),
      hasMore: page.items.length > limit,
    };
  });
}

export async function listDonationEvents(site: string, donationId: string) {
  z.uuid().parse(donationId);
  return transaction(site, async (tx) => {
    const donation = await tx.getDocument(donationCollection.name, donationId);
    if (!donation || donation.doc.siteId !== site) {
      throw missing();
    }
    const result = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await tx.queryDocuments({
        collections: [donationEventCollection.name],
        where: [
          { field: "siteId", value: site, scalar: true },
          { field: "donationId", value: donationId, scalar: true },
        ],
        sort: { field: "occurredAt", dir: "asc" },
        offset,
        limit: 1000,
      });
      result.push(
        ...page.items.map((r) => ({
          id: r.id,
          ...z
            .object({
              eventKey: z.string(),
              status: donationStatus,
              refundedMinor: z.int().nonnegative(),
              occurredAt: z.iso.datetime({ offset: true }),
              actor: z.string(),
            })
            .parse(r.doc),
        })),
      );
      if (result.length > 10_000) {
        throw conflict();
      }
      if (page.items.length < 1000) {
        break;
      }
    }
    return result;
  });
}

import { assertFeatureEnabled } from "./feature-controls.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { appendBusinessActivity, businessActivityCollection } from "./business-activity.ts";
import { calculateInvoice } from "./invoice-calculation.ts";
import {
  invoiceCollection,
  invoiceDocument,
  invoiceIssueInput,
  invoiceSequenceCollection,
} from "./invoice-model.ts";

const conflict = () => new CmsError("Invoice conflicts with its recorded state.", "CONFLICT");
const missing = () => new CmsError("Invoice or contact not found.", "NOT_FOUND");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }
  if (value && typeof value === "object") {
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([k, v]) => JSON.stringify(k) + ":" + canonical(v))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}
async function transaction<T>(site: string, fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Invoices require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Invoice locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      invoiceCollection.name,
      invoiceSequenceCollection.name,
      businessActivityCollection.name,
      featureControlsCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    await assertFeatureEnabled(site, "invbuilder", tx);
    return fn(tx);
  });
}
async function activeContact(tx: StorageOps, site: string, id: string) {
  const row = await tx.getDocument(contactCollection.name, id);
  if (!row || row.deletedAt || row.doc.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
}
function view(id: string, raw: Record<string, unknown>) {
  const doc = invoiceDocument.parse(raw);
  if (Boolean(doc.proposalId) !== Boolean(doc.proposalRevision)) {
    throw conflict();
  }
  const total = calculateInvoice(doc.pricing);
  if (canonical(total) !== canonical(doc.total)) {
    throw conflict();
  }
  return {
    id,
    contactId: doc.contactId,
    number: doc.number,
    state: doc.sourceLifecycle === "deleted" ? ("deleted" as const) : doc.state,
    pricing: doc.pricing,
    total,
    issuedAt: doc.issuedAt,
    revision: doc._revision,
    ...(doc.proposalId && doc.proposalRevision
      ? { proposalId: doc.proposalId, proposalRevision: doc.proposalRevision }
      : null),
  };
}
async function nextNumber(tx: StorageOps, site: string) {
  const result = await tx.queryDocuments({
    collections: [invoiceSequenceCollection.name],
    where: [{ field: "siteId", value: site, scalar: true }],
    limit: 2,
  });
  if (result.items.length > 1) {
    throw conflict();
  }
  const row = result.items[0];
  const last = row
    ? z
        .int()
        .nonnegative()
        .max(Number.MAX_SAFE_INTEGER - 1)
        .parse(row.doc.lastNumber)
    : 0;
  const id = row?.id ?? crypto.randomUUID();
  await tx.putDocument(
    {
      collection: invoiceSequenceCollection.name,
      id,
      doc: { siteId: site, lastNumber: last + 1 },
      updatedAt: new Date().toISOString(),
    },
    index(id),
  );
  return "I-" + (last + 1);
}
export async function issueInvoice(
  site: string,
  actor: string,
  input: unknown,
  transactionContext?: StorageOps,
  source?: { ref: string; lifecycle: "active" | "deleted" },
  proposal?: { id: string; revision: number },
) {
  const data = invoiceIssueInput.parse(input);
  if (proposal) {
    z.strictObject({ id: z.uuid(), revision: z.int().positive() }).parse(proposal);
    if (source || data.key !== proposal.id) {
      throw conflict();
    }
  }
  let total: ReturnType<typeof calculateInvoice>;
  try {
    total = calculateInvoice(data.pricing);
  } catch {
    throw new CmsError("Invoice pricing is invalid.", "BAD_REQUEST");
  }
  const digest = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(
        canonical({
          ...(proposal ? { proposal } : { actor }),
          ...data,
          ...(source ? { source } : null),
        }),
      ),
    ),
  );
  const requestHash = Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
  const execute = async (tx: StorageOps) => {
    if (transactionContext) {
      await assertFeatureEnabled(site, "invbuilder", tx);
    }
    await activeContact(tx, site, data.contactId);
    const existing = await tx.queryDocuments({
      collections: [invoiceCollection.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "key", value: data.key, scalar: true },
      ],
      limit: 2,
    });
    if (existing.items.length > 1) {
      throw conflict();
    }
    if (existing.items[0]) {
      const row = existing.items[0];
      if (invoiceDocument.parse(row.doc).requestHash !== requestHash) {
        throw conflict();
      }
      return view(row.id, row.doc);
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const doc = invoiceDocument.parse({
      ...data,
      siteId: site,
      requestHash,
      number: await nextNumber(tx, site),
      total,
      state: "issued",
      issuedBy: actor,
      issuedAt: now,
      _revision: 1,
      ...(source ? { sourceRef: source.ref, sourceLifecycle: source.lifecycle } : null),
      ...(proposal ? { proposalId: proposal.id, proposalRevision: proposal.revision } : null),
    });
    const json = z.record(z.string(), z.json()).parse(doc);
    await tx.putDocument(
      { collection: invoiceCollection.name, id, doc: json, updatedAt: now },
      index(id),
    );
    await tx.insertRevision({
      id: crypto.randomUUID(),
      collection: invoiceCollection.name,
      docId: id,
      revision: 1,
      doc: json,
      actor,
      summary: "Issued private invoice",
      createdAt: now,
    });
    await appendBusinessActivity(tx, {
      siteId: site,
      target: { type: "contact", id: data.contactId },
      type: "invoice-issued",
      sourceId: id,
      revision: 1,
      actor,
      occurredAt: now,
    });
    return view(id, doc);
  };
  return transactionContext ? execute(transactionContext) : transaction(site, execute);
}
export async function getInvoice(site: string, id: string) {
  z.uuid().parse(id);
  return transaction(site, async (tx) => {
    const row = await tx.getDocument(invoiceCollection.name, id);
    if (!row || row.deletedAt || row.doc.siteId !== site) {
      throw missing();
    }
    const doc = invoiceDocument.parse(row.doc);
    await activeContact(tx, site, doc.contactId);
    return view(id, doc);
  });
}
export async function listInvoices(
  site: string,
  contactId: string,
  page: { offset?: number; limit?: number } = {},
) {
  z.uuid().parse(contactId);
  const offset = z
    .int()
    .min(0)
    .max(1_000_000)
    .parse(page.offset ?? 0);
  const limit = z
    .int()
    .min(1)
    .max(100)
    .parse(page.limit ?? 25);
  return transaction(site, async (tx) => {
    await activeContact(tx, site, contactId);
    const rows = await tx.queryDocuments({
      collections: [invoiceCollection.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "contactId", value: contactId, scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: limit + 1,
    });
    return {
      items: rows.items.slice(0, limit).map((row) => view(row.id, row.doc)),
      hasMore: rows.items.length > limit,
    };
  });
}

/** The caller holds the invoice and contact collection locks. */
export async function readInvoiceInTransaction(tx: StorageOps, site: string, id: string) {
  await assertFeatureEnabled(site, "invbuilder", tx);
  const row = await tx.getDocument(invoiceCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  const doc = invoiceDocument.parse(row.doc);
  await activeContact(tx, site, doc.contactId);
  return view(id, doc);
}

/** Update only the lifecycle of an invoice owned by the verified store order. */
export async function setStoreInvoiceLifecycle(
  tx: StorageOps,
  site: string,
  id: string,
  sourceRef: string,
  lifecycle: "active" | "deleted",
  actor: string,
) {
  const row = await tx.getDocument(invoiceCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  const current = invoiceDocument.parse(row.doc);
  if (current.sourceRef !== sourceRef || !current.sourceLifecycle) {
    throw conflict();
  }
  if (current.sourceLifecycle === lifecycle) {
    return;
  }
  await assertFeatureEnabled(site, "invbuilder", tx);
  const now = new Date().toISOString();
  const doc = { ...current, sourceLifecycle: lifecycle, _revision: current._revision + 1 };
  const json = z.record(z.string(), z.json()).parse(doc);
  await tx.putDocument(
    { collection: invoiceCollection.name, id, doc: json, updatedAt: now },
    index(id),
  );
  await tx.insertRevision({
    id: crypto.randomUUID(),
    collection: invoiceCollection.name,
    docId: id,
    revision: doc._revision,
    doc: json,
    actor,
    summary: "Changed store invoice lifecycle",
    createdAt: now,
  });
  await appendBusinessActivity(tx, {
    siteId: site,
    target: { type: "contact", id: doc.contactId },
    type: "invoice-source-state-changed",
    sourceId: id,
    revision: doc._revision,
    actor,
    occurredAt: now,
  });
}

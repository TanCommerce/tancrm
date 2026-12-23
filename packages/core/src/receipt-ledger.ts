import { assertFeatureEnabled } from "./feature-controls.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { appendBusinessActivity, businessActivityCollection } from "./business-activity.ts";
import { invoiceCollection } from "./invoice-model.ts";
import { readInvoiceInTransaction } from "./invoices.ts";
import {
  receiptCollection,
  receiptDocument,
  receiptInput,
  receiptStatusInput,
  reversalCollection,
  reversalDocument,
  reversalInput,
} from "./receipt-ledger-model.ts";

const conflict = () =>
  new CmsError("Receipt ledger conflicts with its recorded state.", "CONFLICT");
const missing = () => new CmsError("Receipt or invoice not found.", "NOT_FOUND");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const json = (value: unknown) => z.record(z.string(), z.json()).parse(value);
async function hash(value: unknown) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(value))),
  );
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
async function transaction<T>(site: string, fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Receipt ledgers require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Receipt locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      invoiceCollection.name,
      receiptCollection.name,
      reversalCollection.name,
      businessActivityCollection.name,
      featureControlsCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    await assertFeatureEnabled(site, "transactions", tx);
    return fn(tx);
  });
}
async function rows(
  tx: StorageOps,
  collection: string,
  site: string,
  field: string,
  value: string,
  extra?: { field: string; value: string },
) {
  const items: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field, value, scalar: true },
        ...(extra ? [{ ...extra, scalar: true }] : []),
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    items.push(...page.items);
    if (items.length > 10_000) {
      throw conflict();
    }
    if (page.items.length < 1000) {
      return items;
    }
  }
}
async function byReference(
  tx: StorageOps,
  collection: string,
  site: string,
  source: string,
  externalId: string,
) {
  const result = await rows(tx, collection, site, "externalId", externalId, {
    field: "source",
    value: source,
  });
  if (result.length > 1) {
    throw conflict();
  }
  return result[0];
}
function receiptView(id: string, raw: Record<string, unknown>) {
  const doc = receiptDocument.parse(raw);
  return {
    id,
    invoiceId: doc.invoiceId,
    contactId: doc.contactId,
    source: doc.source,
    externalId: doc.externalId,
    currency: doc.currency,
    amountMinor: doc.amountMinor,
    feeMinor: doc.feeMinor,
    taxMinor: doc.taxMinor,
    discountMinor: doc.discountMinor,
    occurredAt: doc.occurredAt,
    status: doc.status,
    revision: doc.revision,
  };
}
function reversalView(id: string, raw: Record<string, unknown>) {
  const doc = reversalDocument.parse(raw);
  return {
    id,
    receiptId: doc.receiptId,
    invoiceId: doc.invoiceId,
    source: doc.source,
    externalId: doc.externalId,
    amountMinor: doc.amountMinor,
    feeReturnedMinor: doc.feeReturnedMinor,
    taxReversedMinor: doc.taxReversedMinor,
    discountReversedMinor: doc.discountReversedMinor,
    occurredAt: doc.occurredAt,
  };
}
async function receiptAt(tx: StorageOps, site: string, id: string) {
  const row = await tx.getDocument(receiptCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  const doc = receiptDocument.parse(row.doc);
  const invoice = await readInvoiceInTransaction(tx, site, doc.invoiceId);
  if (invoice.contactId !== doc.contactId || invoice.total.currency !== doc.currency) {
    throw conflict();
  }
  return doc;
}
async function saveReceipt(
  tx: StorageOps,
  id: string,
  doc: z.output<typeof receiptDocument>,
  actor: string,
) {
  await tx.putDocument(
    { collection: receiptCollection.name, id, doc: json(doc), updatedAt: doc.updatedAt },
    index(id),
  );
  await tx.insertRevision({
    id: crypto.randomUUID(),
    collection: receiptCollection.name,
    docId: id,
    revision: doc.revision,
    doc: json(doc),
    actor,
    summary: "Recorded receipt status",
    createdAt: doc.updatedAt,
  });
}
export async function recordReceipt(
  site: string,
  actor: string,
  input: unknown,
  transactionContext?: StorageOps,
) {
  const data = receiptInput.parse(input);
  const requestHash = await hash(data);
  const execute = async (tx: StorageOps) => {
    await assertFeatureEnabled(site, "transactions", tx);
    const invoice = await readInvoiceInTransaction(tx, site, data.invoiceId);
    if (invoice.state !== "issued" || invoice.total.currency !== data.currency) {
      throw conflict();
    }
    const existing = await byReference(
      tx,
      receiptCollection.name,
      site,
      data.source,
      data.externalId,
    );
    if (existing) {
      const prior = receiptDocument.parse(existing.doc);
      if (prior.requestHash !== requestHash) {
        throw conflict();
      }
      return receiptView(existing.id, existing.doc);
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const doc = receiptDocument.parse({
      ...data,
      siteId: site,
      contactId: invoice.contactId,
      initialStatus: data.status,
      requestHash,
      createdBy: actor,
      updatedBy: actor,
      updatedAt: now,
      revision: 1,
    });
    await saveReceipt(tx, id, doc, actor);
    await appendBusinessActivity(tx, {
      siteId: site,
      target: { type: "contact", id: invoice.contactId },
      type: "receipt-recorded",
      sourceId: id,
      revision: 1,
      actor,
      occurredAt: now,
    });
    return receiptView(id, doc);
  };
  return transactionContext ? execute(transactionContext) : transaction(site, execute);
}
export async function changeReceiptStatus(site: string, actor: string, input: unknown) {
  const data = receiptStatusInput.parse(input);
  return transaction(site, async (tx) => {
    const prior = await receiptAt(tx, site, data.id);
    if (
      prior.revision === data.revision + 1 &&
      prior.status === data.status &&
      prior.updatedBy === actor
    ) {
      return receiptView(data.id, prior);
    }
    if (
      prior.revision !== data.revision ||
      prior.status !== "pending" ||
      data.status === "pending"
    ) {
      throw conflict();
    }
    const now = new Date().toISOString();
    const doc = receiptDocument.parse({
      ...prior,
      status: data.status,
      revision: prior.revision + 1,
      updatedBy: actor,
      updatedAt: now,
    });
    await saveReceipt(tx, data.id, doc, actor);
    await appendBusinessActivity(tx, {
      siteId: site,
      target: { type: "contact", id: doc.contactId },
      type: "receipt-status-changed",
      sourceId: data.id,
      revision: doc.revision,
      actor,
      occurredAt: now,
    });
    return receiptView(data.id, doc);
  });
}
export async function recordReversal(
  site: string,
  actor: string,
  input: unknown,
  transactionContext?: StorageOps,
) {
  const data = reversalInput.parse(input);
  const requestHash = await hash(data);
  const execute = async (tx: StorageOps) => {
    await assertFeatureEnabled(site, "transactions", tx);
    const receipt = await receiptAt(tx, site, data.receiptId);
    const existing = await byReference(
      tx,
      reversalCollection.name,
      site,
      data.source,
      data.externalId,
    );
    if (existing) {
      if (reversalDocument.parse(existing.doc).requestHash !== requestHash) {
        throw conflict();
      }
      return reversalView(existing.id, existing.doc);
    }
    if (
      receipt.status !== "settled" ||
      Date.parse(data.occurredAt) < Date.parse(receipt.occurredAt)
    ) {
      throw conflict();
    }
    const prior = (await rows(tx, reversalCollection.name, site, "receiptId", data.receiptId)).map(
      (r) => reversalDocument.parse(r.doc),
    );
    for (const [field, original] of [
      ["amountMinor", receipt.amountMinor],
      ["feeReturnedMinor", receipt.feeMinor],
      ["taxReversedMinor", receipt.taxMinor],
      ["discountReversedMinor", receipt.discountMinor],
    ] as const) {
      const sum = prior.reduce((n, r) => n + BigInt(r[field]), BigInt(data[field]));
      if (sum > BigInt(original)) {
        throw conflict();
      }
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const doc = reversalDocument.parse({
      ...data,
      siteId: site,
      contactId: receipt.contactId,
      invoiceId: receipt.invoiceId,
      requestHash,
      createdBy: actor,
      recordedAt: now,
    });
    await tx.putDocument(
      { collection: reversalCollection.name, id, doc: json(doc), updatedAt: now },
      index(id),
    );
    await appendBusinessActivity(tx, {
      siteId: site,
      target: { type: "contact", id: receipt.contactId },
      type: "receipt-reversed",
      sourceId: id,
      revision: 1,
      actor,
      occurredAt: now,
    });
    return reversalView(id, doc);
  };
  return transactionContext ? execute(transactionContext) : transaction(site, execute);
}
function safe(value: bigint) {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) {
    throw conflict();
  }
  return Number(value);
}
export async function ledgerInTransaction(tx: StorageOps, site: string, invoiceId: string) {
  await assertFeatureEnabled(site, "transactions", tx);
  const invoice = await readInvoiceInTransaction(tx, site, invoiceId);
  const receipts = (await rows(tx, receiptCollection.name, site, "invoiceId", invoiceId)).map((r) =>
    receiptView(r.id, r.doc),
  );
  const reversals = (await rows(tx, reversalCollection.name, site, "invoiceId", invoiceId)).map(
    (r) => reversalView(r.id, r.doc),
  );
  let gross = 0n,
    fee = 0n,
    tax = 0n,
    discount = 0n;
  for (const r of receipts) {
    if (r.currency !== invoice.total.currency) {
      throw conflict();
    }
    if (r.status === "settled") {
      gross += BigInt(r.amountMinor);
      fee += BigInt(r.feeMinor);
      tax += BigInt(r.taxMinor);
      discount += BigInt(r.discountMinor);
    }
  }
  const settledIds = new Set(receipts.filter((r) => r.status === "settled").map((r) => r.id));
  let reversed = 0n;
  for (const r of reversals) {
    if (!settledIds.has(r.receiptId)) {
      throw conflict();
    }
    reversed += BigInt(r.amountMinor);
    fee -= BigInt(r.feeReturnedMinor);
    tax -= BigInt(r.taxReversedMinor);
    discount -= BigInt(r.discountReversedMinor);
  }
  const applied = gross - reversed;
  const due = BigInt(invoice.total.totalMinor) - applied;
  return {
    invoice,
    receipts,
    reversals,
    balance: {
      currency: invoice.total.currency,
      totalMinor: invoice.total.totalMinor,
      appliedMinor: safe(applied),
      reversedMinor: safe(reversed),
      outstandingMinor: safe(due > 0n ? due : 0n),
      creditMinor: safe(due < 0n ? -due : 0n),
      feeMinor: safe(fee),
      taxMinor: safe(tax),
      discountMinor: safe(discount),
      netMinor: applied >= fee ? safe(applied - fee) : -safe(fee - applied),
    },
  };
}
export async function getInvoiceLedger(site: string, invoiceId: string) {
  z.uuid().parse(invoiceId);
  return transaction(site, (tx) => ledgerInTransaction(tx, site, invoiceId));
}
export async function getContactStatement(site: string, contactId: string) {
  z.uuid().parse(contactId);
  return transaction(site, async (tx) => {
    const contact = await tx.getDocument(contactCollection.name, contactId);
    if (!contact || contact.deletedAt || contact.doc.deletedAt || contact.doc.siteId !== site) {
      throw missing();
    }
    const items = [];
    for (let offset = 0; ; offset += 1000) {
      const result = await tx.queryDocuments({
        collections: [invoiceCollection.name],
        where: [
          { field: "siteId", value: site, scalar: true },
          { field: "contactId", value: contactId, scalar: true },
        ],
        sort: { field: "id", dir: "asc" },
        offset,
        limit: 1000,
      });
      if (offset + result.items.length > 10_000) {
        throw conflict();
      }
      for (const row of result.items) {
        const ledger = await ledgerInTransaction(tx, site, row.id);
        items.push({
          invoiceId: row.id,
          number: ledger.invoice.number,
          issuedAt: ledger.invoice.issuedAt,
          balance: ledger.balance,
        });
      }
      if (result.items.length < 1000) {
        break;
      }
    }
    return { contactId, items };
  });
}

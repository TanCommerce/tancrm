import { invoiceCollection, invoiceSequenceCollection } from "./invoice-model.ts";
import { issueInvoice, setStoreInvoiceLifecycle } from "./invoices.ts";
import { calculateInvoice } from "./invoice-calculation.ts";
import { recordReceipt, recordReversal } from "./receipt-ledger.ts";
import { receiptCollection, reversalCollection } from "./receipt-ledger-model.ts";
import { businessActivityCollection } from "./business-activity-model.ts";
import { portalGrantCollection } from "./incoming-model.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import { statusSettingsCollection } from "./status-model.ts";
import { tagCollection, tagMembershipCollection } from "./contact-tag-model.ts";
import { addContactTagsInTransaction, validateContactTagsInTransaction } from "./contact-tags.ts";
import { contactView, saveContact } from "./contacts.ts";
import { storeMappingInput, defaultStoreMapping } from "./store-sync-model.ts";
import { createHash } from "node:crypto";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { assertFeatureEnabled } from "./feature-controls.ts";
import { identityLinkCollection } from "./incoming-model.ts";
import type { SourceContext } from "./incoming-model.ts";
import { classifyIncoming, createIdentityLink } from "./incoming.ts";
import {
  storeBindingInput,
  storeConnectionInput,
  storeEventInput,
  storePageInput,
  storeReviewInput,
  storeConnectionCollection as connections,
  storeOrderCollection as orders,
  storeEventCollection as events,
  storeBindingCollection as bindings,
  storeCollections,
} from "./store-sync-model.ts";
import type { StoreEvent } from "./store-sync-model.ts";

const missing = () => new CmsError("Store connection or record not found.", "NOT_FOUND");
const conflict = () => new CmsError("Store data requires review.", "CONFLICT");
const denied = () => new CmsError("Store connection is unavailable.", "FORBIDDEN");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const digest = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const scope = (siteId: string, instanceId: string): SourceContext => ({
  siteId,
  sourceId: "native-store",
  instanceId,
  state: "active",
});
export const storeDataCollections = [
  ...storeCollections,
  contactCollection.name,
  identityLinkCollection.name,
  featureControlsCollection.name,
  invoiceCollection.name,
  invoiceSequenceCollection.name,
  receiptCollection.name,
  reversalCollection.name,
  businessActivityCollection.name,
  portalGrantCollection.name,
  portalPolicyCollection.name,
  statusSettingsCollection.name,
  tagCollection.name,
  tagMembershipCollection.name,
];

async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Store synchronization requires atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "Store synchronization requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const name of [...new Set(storeDataCollections)].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function put(tx: StorageOps, collection: string, id: string, doc: Record<string, unknown>) {
  await tx.putDocument(
    {
      collection,
      id,
      doc: z.record(z.string(), z.json()).parse(doc),
      updatedAt: new Date().toISOString(),
    },
    index(id),
  );
}
async function find(tx: StorageOps, collection: string, fields: Record<string, string>) {
  const result = await tx.queryDocuments({
    collections: [collection],
    where: Object.entries(fields).map(([field, value]) => ({ field, value, scalar: true })),
    sort: { field: "id", dir: "asc" },
    limit: 2,
  });
  if (result.items.length > 1) {
    throw conflict();
  }
  return result.items[0];
}
async function connection(tx: StorageOps, site: string, id: string, active = true) {
  const row = await tx.getDocument(connections.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  if (active) {
    if (row.doc.state !== "active") {
      throw denied();
    }
    await assertFeatureEnabled(site, "woo-sync", tx);
  }
  return row;
}
export async function createStoreConnection(site: string, actor: string, input: unknown) {
  const data = storeConnectionInput.parse(input);
  return transaction(async (tx) => {
    await assertFeatureEnabled(site, "woo-sync", tx);
    const id = crypto.randomUUID();
    await put(tx, connections.name, id, {
      siteId: site,
      ...data,
      state: "active",
      scanId: crypto.randomUUID(),
      cursor: null,
      complete: false,
      updatedBy: actor,
      mapping: defaultStoreMapping,
    });
    return { id, name: data.name };
  });
}
export async function disconnectStore(site: string, actor: string, id: string) {
  z.uuid().parse(id);
  return transaction(async (tx) => {
    const row = await connection(tx, site, id, false);
    if (row.doc.state !== "disconnected") {
      await put(tx, connections.name, id, { ...row.doc, state: "disconnected", updatedBy: actor });
    }
    return { disconnected: true };
  });
}
export async function bindStoreIdentity(site: string, actor: string, id: string, input: unknown) {
  const data = storeBindingInput.parse(input);
  return transaction(async (tx) => {
    await connection(tx, site, id);
    const contact = await tx.getDocument(contactCollection.name, data.contactId);
    if (!contact || contact.deletedAt || contact.doc.deletedAt || contact.doc.siteId !== site) {
      throw missing();
    }
    const link = await createIdentityLink(
      scope(site, id),
      {
        subject: data.subject,
        proofType: "staff-attested-store",
        verifierId: actor,
        verifiedAt: new Date().toISOString(),
      },
      data.contactId,
      actor,
      async () => true,
      tx,
    );
    await put(tx, bindings.name, link.id, {
      siteId: site,
      connectionId: id,
      subject: data.subject,
      contactId: data.contactId,
      evidence: data.evidence,
      actor,
    });
    return { id: link.id };
  });
}
type Settlement = NonNullable<StoreEvent["settlements"]>[number];

/** Cumulative provider evidence can grow, but recorded captures and refunds cannot change. */
function settlementContinuation(
  previous: Settlement[] | undefined,
  next: Settlement[] | undefined,
  allowNew: boolean,
) {
  if (!previous?.length) {
    return allowNew || !next?.length;
  }
  if (!next || (!allowNew && next.length !== previous.length)) {
    return false;
  }
  return previous.every((capture) => {
    const current = next.find((item) => item.externalId === capture.externalId);
    return (
      current &&
      current.amountMinor === capture.amountMinor &&
      current.occurredAt === capture.occurredAt &&
      current.feeMinor === capture.feeMinor &&
      current.taxMinor === capture.taxMinor &&
      current.discountMinor === capture.discountMinor &&
      (allowNew || current.refunds.length === capture.refunds.length) &&
      capture.refunds.every((refund) =>
        current.refunds.some(
          (item) =>
            item.externalId === refund.externalId &&
            item.amountMinor === refund.amountMinor &&
            item.occurredAt === refund.occurredAt &&
            item.feeReturnedMinor === refund.feeReturnedMinor &&
            item.taxReversedMinor === refund.taxReversedMinor &&
            item.discountReversedMinor === refund.discountReversedMinor,
        ),
      )
    );
  });
}
async function reconcileSettlements(
  tx: StorageOps,
  site: string,
  connectionId: string,
  invoiceId: string,
  event: StoreEvent,
) {
  for (const capture of event.settlements ?? []) {
    const receipt = await recordReceipt(
      site,
      "store-sync",
      {
        invoiceId,
        source: "native-store",
        externalId: digest([connectionId, "capture", capture.externalId]),
        currency: event.currency,
        amountMinor: capture.amountMinor,
        feeMinor: capture.feeMinor,
        taxMinor: capture.taxMinor,
        discountMinor: capture.discountMinor,
        occurredAt: capture.occurredAt,
        status: "settled",
      },
      tx,
    );
    for (const refund of capture.refunds) {
      await recordReversal(
        site,
        "store-sync",
        {
          receiptId: receipt.id,
          source: "native-store",
          externalId: digest([connectionId, "refund", refund.externalId]),
          amountMinor: refund.amountMinor,
          feeReturnedMinor: refund.feeReturnedMinor,
          taxReversedMinor: refund.taxReversedMinor,
          discountReversedMinor: refund.discountReversedMinor,
          occurredAt: refund.occurredAt,
        },
        tx,
      );
    }
  }
}

async function apply(
  tx: StorageOps,
  site: string,
  id: string,
  event: StoreEvent,
  reviewed?: { contactId: string; actor: string; evidence: string },
) {
  await connection(tx, site, id);
  const prior = await find(tx, events.name, {
    siteId: site,
    connectionId: id,
    eventId: event.eventId,
  });
  const hash = digest(event);
  if (prior && prior.doc.digest !== hash) {
    throw conflict();
  }
  if (prior && prior.doc.state !== "pending") {
    return { state: z.string().parse(prior.doc.state), replayed: true };
  }
  if (prior && !reviewed) {
    return { state: "pending", replayed: true };
  }
  const existing = await find(tx, orders.name, {
    siteId: site,
    connectionId: id,
    orderId: event.orderId,
  });
  const match = reviewed
    ? { contactId: reviewed.contactId, reason: "reviewed" }
    : await classifyIncoming(tx, scope(site, id), {
        siteId: site,
        itemKey: event.eventId,
        subject: event.subject,
        additionalSubjects: event.additionalSubjects,
        ...(event.email ? { email: event.email } : {}),
        activityKind: "store-event",
        summary: "Store order update",
      });
  let contactId = match.contactId;
  let reason: string = match.reason;
  let state = contactId ? "applied" : "pending";
  if (reviewed) {
    const contact = await tx.getDocument(contactCollection.name, reviewed.contactId);
    if (!contact || contact.deletedAt || contact.doc.deletedAt || contact.doc.siteId !== site) {
      throw missing();
    }
  }
  if (existing && contactId && existing.doc.contactId !== contactId) {
    state = "pending";
    reason = "order-identity-conflict";
    contactId = undefined;
  }
  if (existing && contactId) {
    const previous = storeEventInput.parse(existing.doc.snapshot);
    if (event.version <= previous.version) {
      state = "stale";
      reason = "older-or-equal";
    } else if (previous.lifecycle === "delete") {
      state = "stale";
      reason = "deleted";
    } else if (
      event.currency !== previous.currency ||
      event.refundedMinor < previous.refundedMinor ||
      (previous.lifecycle === "trash" &&
        event.lifecycle !== "recover" &&
        event.lifecycle !== "delete" &&
        event.lifecycle !== "trash") ||
      (event.lifecycle === "recover" && previous.lifecycle !== "trash")
    ) {
      state = "pending";
      reason = "invalid-transition";
    }
  } else if (!existing && contactId && event.lifecycle === "recover") {
    state = "pending";
    reason = "missing-order";
  }
  const invoiceId = existing?.doc.invoiceId ? z.uuid().parse(existing.doc.invoiceId) : undefined;
  const mapping = mappingFor((await connection(tx, site, id)).doc);
  const shouldIssue =
    mapping.createInvoice &&
    !invoiceId &&
    (event.lifecycle === "active" || event.lifecycle === "recover") &&
    (event.status === "processing" || event.status === "completed");
  if (state === "applied" && invoiceId && existing) {
    const previous = storeEventInput.parse(existing.doc.snapshot);
    if (event.totalMinor !== previous.totalMinor) {
      state = "pending";
      reason = "invoiced-total-changed";
    }
  }
  if (state === "applied") {
    const previous = existing ? storeEventInput.parse(existing.doc.snapshot) : undefined;
    const allowNew = event.lifecycle === "active" || event.lifecycle === "recover";
    if (!settlementContinuation(previous?.settlements, event.settlements, allowNew)) {
      state = "pending";
      reason = "settlement-evidence-changed";
    } else if (event.settlements?.length && !invoiceId && !shouldIssue) {
      state = "pending";
      reason = "settlement-invoice-required";
    }
  }
  if (state === "applied" && shouldIssue) {
    try {
      const total = calculateInvoice(event.invoicePricing);
      if (total.currency !== event.currency || total.totalMinor !== event.totalMinor) {
        state = "pending";
        reason = "invoice-pricing-mismatch";
      }
    } catch {
      state = "pending";
      reason = "invoice-pricing-required";
    }
  }
  if (state === "applied" && contactId) {
    await applyStoreMapping(tx, site, id, contactId, event, reviewed?.actor ?? "store-sync");
    const orderId = existing?.id ?? crypto.randomUUID();
    const sourceRef = digest([site, id, event.orderId]);
    let linkedInvoice = invoiceId;
    if (shouldIssue) {
      const invoice = await issueInvoice(
        site,
        reviewed?.actor ?? "store-sync",
        {
          key: crypto.randomUUID(),
          contactId,
          pricing: event.invoicePricing,
        },
        tx,
        { ref: sourceRef, lifecycle: "active" },
      );
      linkedInvoice = invoice.id;
    }
    if (linkedInvoice) {
      await setStoreInvoiceLifecycle(
        tx,
        site,
        linkedInvoice,
        sourceRef,
        event.lifecycle === "trash" || event.lifecycle === "delete" ? "deleted" : "active",
        reviewed?.actor ?? "store-sync",
      );
    }
    if (
      linkedInvoice &&
      event.settlements?.length &&
      (event.lifecycle === "active" || event.lifecycle === "recover")
    ) {
      await reconcileSettlements(tx, site, id, linkedInvoice, event);
    }
    await put(tx, orders.name, orderId, {
      siteId: site,
      connectionId: id,
      orderId: event.orderId,
      contactId,
      lifecycle: event.lifecycle,
      status: event.status,
      currency: event.currency,
      ...(linkedInvoice ? { invoiceId: linkedInvoice } : {}),
      snapshot: event,
    });
  }
  const eventId = prior?.id ?? crypto.randomUUID();
  await put(tx, events.name, eventId, {
    siteId: site,
    connectionId: id,
    eventId: event.eventId,
    digest: hash,
    state,
    reason,
    payload: event,
    ...(contactId ? { contactId } : {}),
    ...(state === "applied"
      ? {
          effect: {
            currency: event.currency,
            refundDeltaMinor:
              event.refundedMinor -
              (existing ? storeEventInput.parse(existing.doc.snapshot).refundedMinor : 0),
          },
        }
      : {}),
    ...(reviewed ? { reviewedBy: reviewed.actor, evidence: reviewed.evidence } : {}),
  });
  return { state, replayed: false };
}
export async function reviewStoreEvent(site: string, actor: string, id: string, input: unknown) {
  const data = storeReviewInput.parse(input);
  return transaction(async (tx) => {
    await connection(tx, site, id);
    const row = await find(tx, events.name, {
      siteId: site,
      connectionId: id,
      eventId: data.eventId,
    });
    if (!row) {
      throw missing();
    }
    if (row.doc.state !== "pending") {
      throw conflict();
    }
    return apply(tx, site, id, storeEventInput.parse(row.doc.payload), {
      contactId: data.contactId,
      actor,
      evidence: data.evidence,
    });
  });
}
export async function listStoreOrders(site: string, id: string) {
  return transaction(async (tx) => {
    await connection(tx, site, id, false);
    const result: Array<Record<string, unknown>> = [];
    for (let offset = 0; ; offset += 100) {
      const page = await tx.queryDocuments({
        collections: [orders.name],
        where: [
          { field: "siteId", value: site, scalar: true },
          { field: "connectionId", value: id, scalar: true },
        ],
        sort: { field: "id", dir: "asc" },
        offset,
        limit: 100,
      });
      result.push(
        ...page.items.map((r) => ({
          ...storeEventInput.parse(r.doc.snapshot),
          id: r.id,
          contactId: z.uuid().parse(r.doc.contactId),
          ...(r.doc.invoiceId ? { invoiceId: z.uuid().parse(r.doc.invoiceId) } : {}),
        })),
      );
      if (page.items.length < 100) {
        return result;
      }
      if (result.length >= 10000) {
        throw conflict();
      }
    }
  });
}
export interface StoreSyncAdapterOptions {
  siteId: string;
  connectionId: string;
  verifyEvent: (request: Request) => unknown;
  verifyPage: (request: Request) => unknown;
}
export function createStoreSyncAdapter(options: StoreSyncAdapterOptions) {
  const { siteId, connectionId } = options;
  z.uuid().parse(connectionId);
  if (
    !siteId ||
    typeof options.verifyEvent !== "function" ||
    typeof options.verifyPage !== "function"
  ) {
    throw new TypeError("Store verification callbacks are required.");
  }
  async function verify<T>(
    request: Request,
    callback: (request: Request) => unknown,
    schema: z.ZodType<T>,
  ) {
    try {
      return schema.parse(await callback(request));
    } catch {
      throw denied();
    }
  }
  return Object.freeze({
    async receiveEvent(request: Request) {
      const event = await verify(request, options.verifyEvent, storeEventInput);
      return transaction((tx) => apply(tx, siteId, connectionId, event));
    },
    async getCheckpoint() {
      return transaction(async (tx) => {
        const row = await connection(tx, siteId, connectionId);
        return z.string().nullable().parse(row.doc.cursor);
      });
    },
    async getProgress() {
      return transaction(async (tx) => {
        const row = await connection(tx, siteId, connectionId);
        return {
          scanId: z.uuid().parse(row.doc.scanId),
          cursor: z.string().nullable().parse(row.doc.cursor),
          complete: z.boolean().parse(row.doc.complete),
        };
      });
    },
    async receivePage(request: Request) {
      const page = await verify(request, options.verifyPage, storePageInput);
      const hash = digest(page);
      async function check(tx: StorageOps) {
        const row = await connection(tx, siteId, connectionId);
        if (row.doc.scanId !== page.scanId) {
          throw conflict();
        }
        if (row.doc.lastPageHash === hash) {
          return { row, replayed: true };
        }
        if (row.doc.complete || row.doc.cursor !== page.cursor) {
          throw conflict();
        }
        return { row, replayed: false };
      }
      const initial = await transaction(check);
      if (initial.replayed) {
        return { cursor: page.nextCursor, replayed: true };
      }
      for (const event of page.events) {
        await transaction(async (tx) => {
          await check(tx);
          return apply(tx, siteId, connectionId, event);
        });
      }
      return transaction(async (tx) => {
        const { row, replayed } = await check(tx);
        if (!replayed) {
          await put(tx, connections.name, connectionId, {
            ...row.doc,
            cursor: page.nextCursor,
            complete: page.nextCursor === null,
            lastPageHash: hash,
          });
        }
        return { cursor: page.nextCursor, replayed };
      });
    },
  });
}

export async function listStoreConnections(site: string) {
  return transaction(async (tx) => {
    const result = await tx.queryDocuments({
      collections: [connections.name],
      where: [{ field: "siteId", value: site, scalar: true }],
      sort: { field: "id", dir: "asc" },
      limit: 100,
    });
    return result.items.map((row) => ({
      id: row.id,
      scanId: z.uuid().parse(row.doc.scanId),
      name: z.string().parse(row.doc.name),
      state: z.enum(["active", "disconnected"]).parse(row.doc.state),
      cursor: z.string().nullable().parse(row.doc.cursor),
      complete: z.boolean().parse(row.doc.complete),
    }));
  });
}
export async function listStorePending(site: string, id: string) {
  return transaction(async (tx) => {
    await connection(tx, site, id, false);
    const result = await tx.queryDocuments({
      collections: [events.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "connectionId", value: id, scalar: true },
        { field: "state", value: "pending", scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      limit: 100,
    });
    return result.items.map((row) => ({
      eventId: z.string().parse(row.doc.eventId),
      reason: z.string().parse(row.doc.reason),
      payload: storeEventInput.parse(row.doc.payload),
    }));
  });
}

export async function startStoreScan(site: string, actor: string, id: string, scanId: string) {
  z.uuid().parse(scanId);
  return transaction(async (tx) => {
    const row = await connection(tx, site, id);
    if (row.doc.scanId !== scanId || row.doc.complete !== true) {
      throw conflict();
    }
    const next = crypto.randomUUID();
    await put(tx, connections.name, id, {
      ...row.doc,
      scanId: next,
      cursor: null,
      complete: false,
      lastPageHash: null,
      updatedBy: actor,
    });
    return { scanId: next };
  });
}

function mappingFor(doc: Record<string, unknown>) {
  return storeMappingInput.parse(doc.mapping ?? defaultStoreMapping);
}
export async function getStoreMapping(site: string, id: string) {
  return transaction(async (tx) => mappingFor((await connection(tx, site, id, false)).doc));
}
export async function saveStoreMapping(site: string, actor: string, id: string, input: unknown) {
  const data = storeMappingInput.parse(input);
  return transaction(async (tx) => {
    const row = await connection(tx, site, id);
    if (mappingFor(row.doc).revision !== data.revision) {
      throw conflict();
    }
    await validateContactTagsInTransaction(tx, site, [
      ...Object.values(data.productTags),
      ...Object.values(data.couponTags),
    ]);
    const mapping = { ...data, revision: data.revision + 1 };
    await put(tx, connections.name, id, { ...row.doc, mapping, updatedBy: actor });
    return mapping;
  });
}
async function applyStoreMapping(
  tx: StorageOps,
  site: string,
  id: string,
  contactId: string,
  event: StoreEvent,
  actor: string,
) {
  const mapping = mappingFor((await connection(tx, site, id)).doc);
  const tags = [
    ...(mapping.productEnabled
      ? (event.products ?? []).flatMap((key) =>
          Object.hasOwn(mapping.productTags, key) ? [mapping.productTags[key]!] : [],
        )
      : []),
    ...(mapping.couponEnabled
      ? (event.coupons ?? []).flatMap((key) =>
          Object.hasOwn(mapping.couponTags, key) ? [mapping.couponTags[key]!] : [],
        )
      : []),
  ];
  if (tags.length) {
    await addContactTagsInTransaction(tx, site, actor, contactId, tags);
  }
  if (!mapping.copyBilling && !mapping.copyShipping) {
    return;
  }
  const row = await tx.getDocument(contactCollection.name, contactId);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  const contact = contactView(row.id, row.doc);
  const changes: Record<string, string> = {};
  const fields = ["address1", "address2", "city", "county", "postcode", "country"] as const;
  const secondary = [
    "secondaryAddress1",
    "secondaryAddress2",
    "secondaryCity",
    "secondaryCounty",
    "secondaryPostcode",
    "secondaryCountry",
  ] as const;
  for (const [i, field] of fields.entries()) {
    if (mapping.copyBilling && event.billingAddress?.[field] && !contact[field]) {
      changes[field] = event.billingAddress[field]!;
    }
    const target = secondary[i]!;
    if (mapping.copyShipping && event.shippingAddress?.[field] && !contact[target]) {
      changes[target] = event.shippingAddress[field]!;
    }
  }
  if (Object.keys(changes).length) {
    await saveContact(
      { name: contact.name, email: contact.email, status: contact.status, ...changes },
      actor,
      { id: contactId, revision: contact.revision },
      site,
      undefined,
      undefined,
      true,
      tx,
    );
  }
}

export async function listStoreHistory(site: string, id: string, orderId: string) {
  return transaction(async (tx) => {
    await connection(tx, site, id, false);
    const result: Array<{
      eventId: string;
      version: number;
      lifecycle: string;
      status: string;
      currency: string;
      refundDeltaMinor: number | null;
    }> = [];
    for (let offset = 0; ; offset += 100) {
      const page = await tx.queryDocuments({
        collections: [events.name],
        where: [
          { field: "siteId", value: site, scalar: true },
          { field: "connectionId", value: id, scalar: true },
        ],
        sort: { field: "id", dir: "asc" },
        offset,
        limit: 100,
      });
      for (const row of page.items) {
        const event = storeEventInput.parse(row.doc.payload);
        if (row.doc.state !== "applied" || event.orderId !== orderId) {
          continue;
        }
        const delta =
          row.doc.effect && typeof row.doc.effect === "object"
            ? z.int().nonnegative().parse(Reflect.get(row.doc.effect, "refundDeltaMinor"))
            : null;
        result.push({
          eventId: event.eventId,
          version: event.version,
          lifecycle: event.lifecycle,
          status: event.status,
          currency: event.currency,
          refundDeltaMinor: delta,
        });
      }
      if (page.items.length < 100) {
        return result.sort((a, b) => a.version - b.version);
      }
      if (offset >= 9900) {
        throw conflict();
      }
    }
  });
}

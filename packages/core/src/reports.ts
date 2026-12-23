import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { invoiceCollection } from "./invoice-model.ts";
import { receiptCollection, reversalCollection } from "./receipt-ledger-model.ts";
import { ledgerInTransaction } from "./receipt-ledger.ts";

export const growthReportInput = z
  .strictObject({ start: z.iso.date(), end: z.iso.date() })
  .refine(({ start, end }) => {
    const span = Date.parse(end) - Date.parse(start);
    return span > 0 && span <= 3660 * 86_400_000;
  });
export const valueReportInput = z.strictObject({
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError("Reports require atomic Postgres storage.", "STORAGE_CAPABILITY_MISSING");
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Report locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      invoiceCollection.name,
      receiptCollection.name,
      reversalCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function siteRows(tx: StorageOps, collection: string, site: string) {
  const rows: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [{ field: "siteId", value: site, scalar: true }],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    rows.push(...page.items);
    if (rows.length > 10_000) {
      throw new CmsError("Report exceeds the supported record limit.", "CONFLICT");
    }
    if (page.items.length < 1000) {
      return rows;
    }
  }
}
export async function getGrowthReport(site: string, input: unknown) {
  const { start, end } = growthReportInput.parse(input);
  return transaction(async (tx) => {
    const contacts = await siteRows(tx, contactCollection.name, site);
    const buckets = new Map<string, number>();
    let undated = 0,
      total = 0;
    for (const contact of contacts) {
      if (contact.deletedAt || contact.doc.deletedAt) {
        continue;
      }
      const revisions = await tx.listRevisions(contactCollection.name, contact.id);
      const dates = revisions.flatMap((revision) => {
        const parsed = z.iso.datetime({ offset: true }).safeParse(revision.createdAt);
        return parsed.success && Number.isFinite(Date.parse(parsed.data))
          ? [Date.parse(parsed.data)]
          : [];
      });
      if (!dates.length) {
        undated++;
        continue;
      }
      const date = new Date(Math.min(...dates)).toISOString().slice(0, 10);
      if (date < start || date >= end) {
        continue;
      }
      buckets.set(date, (buckets.get(date) ?? 0) + 1);
      total++;
    }
    return {
      start,
      end,
      total,
      undated,
      buckets: [...buckets]
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([date, count]) => ({ date, count })),
    };
  });
}
function safe(value: bigint) {
  if (value > BigInt(Number.MAX_SAFE_INTEGER) || value < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new CmsError("Report amount exceeds the supported range.", "CONFLICT");
  }
  return Number(value);
}
export async function getContactValueReport(site: string, input: unknown = {}) {
  const { offset, limit } = valueReportInput.parse(input);
  return transaction(async (tx) => {
    const invoices = await siteRows(tx, invoiceCollection.name, site);
    const grouped = new Map<
      string,
      {
        contactId: string;
        currency: string;
        appliedMinor: bigint;
        reversedMinor: bigint;
        feeMinor: bigint;
        taxMinor: bigint;
        discountMinor: bigint;
        netMinor: bigint;
      }
    >();
    const active = new Map<string, string | undefined>();
    for (const row of invoices) {
      const contactId = z.uuid().parse(row.doc.contactId);
      if (!active.has(contactId)) {
        const contact = await tx.getDocument(contactCollection.name, contactId);
        active.set(
          contactId,
          contact &&
            !contact.deletedAt &&
            !contact.doc.deletedAt &&
            contact.doc.siteId === site &&
            typeof contact.doc.name === "string"
            ? contact.doc.name
            : undefined,
        );
      }
      if (!active.get(contactId)) {
        continue;
      }
      const { balance } = await ledgerInTransaction(tx, site, row.id);
      const key = contactId + ":" + balance.currency;
      const item = grouped.get(key) ?? {
        contactId,
        currency: balance.currency,
        appliedMinor: 0n,
        reversedMinor: 0n,
        feeMinor: 0n,
        taxMinor: 0n,
        discountMinor: 0n,
        netMinor: 0n,
      };
      for (const field of [
        "appliedMinor",
        "reversedMinor",
        "feeMinor",
        "taxMinor",
        "discountMinor",
        "netMinor",
      ] as const) {
        item[field] += BigInt(balance[field]);
      }
      grouped.set(key, item);
    }
    const all = [...grouped.values()].sort(
      (a, b) => a.contactId.localeCompare(b.contactId) || a.currency.localeCompare(b.currency),
    );
    return {
      items: all.slice(offset, offset + limit).map((item) => ({
        contactId: item.contactId,
        contactName: active.get(item.contactId)!,
        currency: item.currency,
        appliedMinor: safe(item.appliedMinor),
        reversedMinor: safe(item.reversedMinor),
        feeMinor: safe(item.feeMinor),
        taxMinor: safe(item.taxMinor),
        discountMinor: safe(item.discountMinor),
        netMinor: safe(item.netMinor),
      })),
      hasMore: all.length > offset + limit,
    };
  });
}

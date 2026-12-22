import { associateCompany, saveCompany } from "../src/companies.ts";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { closeStore, getStorage } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { expect, it } from "vite-plus/test";
import { tancrmDefinition, contactCollection } from "../src/definition.ts";
import { tancrm } from "../src/index.ts";
import { createCsvSource, importCsvRow } from "../src/csv-import.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import {
  bindStoreIdentity,
  createStoreConnection,
  createStoreSyncAdapter,
  disconnectStore,
  listStoreOrders,
  saveStoreMapping,
} from "../src/store-sync.ts";
import { recordReceipt, recordReversal } from "../src/receipt-ledger.ts";
import { invoiceCollection } from "../src/invoice-model.ts";
import { receiptCollection, reversalCollection } from "../src/receipt-ledger-model.ts";

// The host owns backup and restore. This test only touches a fresh temporary PGlite directory.
it("restores the empty host snapshot after an interrupted import and store activity", async () => {
  const root = await mkdtemp(join(tmpdir(), "tancrm-snapshot-"));
  const dataDir = join(root, "data");
  const snapshot = join(root, "snapshot");
  const site = "snapshot-site";
  function configure() {
    defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
      blockTypes: [],
      dataDir,
      storage: createPgliteStorage,
      auth: { getUser: () => ({ id: "snapshot-staff", role: "admin" }) },
      plugins: [tancrm({ authorize: () => true, resolveSiteId: () => site })],
    });
  }
  try {
    await closeStore();
    configure();
    await getStorage();
    await closeStore();
    await cp(dataDir, snapshot, { recursive: true });
    configure();
    const source = await createCsvSource(site, "staff", {
      name: "Import",
      evidence: "snapshot-test",
      attest: true,
    });
    const rows = ["a", "b", "c", "d"].map((key) => ({
      key,
      values: { name: key.toUpperCase(), email: key + "@example.test" },
    }));
    for (const row of rows.slice(0, 2)) await importCsvRow(site, "staff", source.id, row);
    await closeStore();
    configure();
    for (const row of rows) await importCsvRow(site, "staff", source.id, row);
    for (const row of rows)
      expect(await importCsvRow(site, "staff", source.id, row)).toMatchObject({ replayed: true });
    expect(
      await importCsvRow(site, "staff", source.id, {
        key: "b",
        values: { name: "Conflict", email: "conflict@example.test" },
      }),
    ).toMatchObject({ state: "pending" });
    const storage = await getStorage();
    const contacts = await storage.queryDocuments({
      collections: [contactCollection.name],
      where: [{ field: "siteId", value: site, scalar: true }],
      limit: 100,
    });
    expect(contacts.items).toHaveLength(4);
    const contactId = contacts.items.find((row) => row.doc.email === "a@example.test")!.id;
    const north = await saveCompany(site, "staff", { name: "North" });
    const south = await saveCompany(site, "staff", { name: "South" });
    for (const [email, companyId] of [
      ["a@example.test", north.id],
      ["b@example.test", north.id],
      ["c@example.test", south.id],
    ]) {
      const person = contacts.items.find((row) => row.doc.email === email)!;
      await associateCompany(site, "staff", { contactId: person.id, companyId });
    }
    await updateFeatureControls(site, "staff", { key: "woo-sync", enabled: true, revision: 0 });
    const connection = await createStoreConnection(site, "staff", {
      name: "Store",
      evidence: "snapshot-store",
    });
    await bindStoreIdentity(site, "staff", connection.id, {
      subject: "account-a",
      contactId,
      evidence: "proof",
      attest: true,
    });
    await saveStoreMapping(site, "staff", connection.id, {
      revision: 0,
      productEnabled: true,
      couponEnabled: true,
      createInvoice: true,
      copyBilling: false,
      copyShipping: false,
      productTags: {},
      couponTags: {},
    });
    const adapter = createStoreSyncAdapter({
      siteId: site,
      connectionId: connection.id,
      verifyEvent: (r) => r.json(),
      verifyPage: (r) => r.json(),
    });
    const { scanId } = await adapter.getProgress();
    const pricing = {
      currency: "USD",
      lines: [{ label: "Item", kind: "item", quantity: "1", unitMinor: 6000, taxBps: 0 }],
    };
    const event = {
      eventId: "order-1",
      orderId: "order-1",
      subject: "account-a",
      version: 1,
      lifecycle: "active",
      status: "completed",
      currency: "USD",
      totalMinor: 6000,
      refundedMinor: 0,
      invoicePricing: pricing,
    };
    const request = (body: unknown) =>
      new Request("https://fixture.example.test", { method: "POST", body: JSON.stringify(body) });
    const page = { scanId, cursor: null, nextCursor: "next", events: [event] };
    await adapter.receivePage(request(page));
    expect(await adapter.receivePage(request(page))).toMatchObject({ replayed: true });
    const refund = { ...event, eventId: "refund-1", version: 2, refundedMinor: 1000 };
    await adapter.receiveEvent(request(refund));
    expect(await adapter.receiveEvent(request(refund))).toMatchObject({ replayed: true });
    expect(await adapter.receiveEvent(request({ ...event, eventId: "old-order" }))).toMatchObject({
      state: "stale",
    });
    const invoices = await storage.queryDocuments({
      collections: [invoiceCollection.name],
      limit: 10,
    });
    expect(invoices.items).toHaveLength(1);
    const invoiceId = invoices.items[0]!.id;
    const receipt = await recordReceipt(site, "staff", {
      invoiceId,
      source: "manual",
      externalId: "receipt-1",
      currency: "USD",
      amountMinor: 6000,
      feeMinor: 0,
      taxMinor: 0,
      discountMinor: 0,
      occurredAt: "2026-12-20T12:00:00.000Z",
      status: "settled",
    });
    await recordReversal(site, "staff", {
      receiptId: receipt.id,
      source: "manual",
      externalId: "refund-1",
      amountMinor: 1000,
      feeReturnedMinor: 0,
      taxReversedMinor: 0,
      discountReversedMinor: 0,
      occurredAt: "2026-12-20T12:00:00.000Z",
    });
    expect(
      (
        await storage.queryDocuments({
          collections: [receiptCollection.name, reversalCollection.name],
          limit: 10,
        })
      ).items,
    ).toHaveLength(2);
    await disconnectStore(site, "staff", connection.id);
    await expect(
      adapter.receiveEvent(request({ ...event, eventId: "late", version: 3 })),
    ).rejects.toThrow();
    expect(await listStoreOrders(site, connection.id)).toHaveLength(1);
    await closeStore();
    await rm(dataDir, { recursive: true, force: true });
    await cp(snapshot, dataDir, { recursive: true });
    configure();
    const restored = await getStorage();
    const collections = tancrmDefinition.collections;
    if (!collections?.length) throw new Error("CRM collections are missing.");
    for (const collection of collections) {
      const result = await restored.queryDocuments({ collections: [collection.name], limit: 1 });
      expect(result.items, collection.name).toHaveLength(0);
    }
  } finally {
    await closeStore();
    await rm(root, { recursive: true, force: true });
  }
}, 60000);

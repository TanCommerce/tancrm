import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { setupIncomingFixture } from "./fixtures/incoming.ts";
import { saveContact } from "../src/contacts.ts";
import { getFeatureControls, updateFeatureControls } from "../src/feature-controls.ts";
import { getInvoice, listInvoices } from "../src/invoices.ts";
import { getInvoiceLedger, recordReceipt } from "../src/receipt-ledger.ts";
import {
  bindStoreIdentity,
  createStoreConnection,
  createStoreSyncAdapter,
  saveStoreMapping,
  listStoreOrders,
} from "../src/store-sync.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("reconciles verified captures and refunds once, separately by currency", async () => {
  const site = "settlement-site";
  await updateFeatureControls(site, "staff", { key: "woo-sync", enabled: true, revision: 0 });
  const connection = await createStoreConnection(site, "staff", {
    name: "Store",
    evidence: "proof",
  });
  const contacts = [];
  for (const subject of ["usd", "eur"]) {
    const contact = await saveContact(
      { name: subject, email: subject + "@example.test" },
      "staff",
      undefined,
      site,
    );
    contacts.push(contact);
    await bindStoreIdentity(site, "staff", connection.id, {
      subject,
      contactId: contact.id,
      evidence: "proof:" + subject,
      attest: true,
    });
  }
  await saveStoreMapping(site, "staff", connection.id, {
    revision: 0,
    productEnabled: false,
    couponEnabled: false,
    copyBilling: false,
    copyShipping: false,
    productTags: {},
    couponTags: {},
    createInvoice: true,
  });
  const adapter = createStoreSyncAdapter({
    siteId: site,
    connectionId: connection.id,
    verifyEvent: (r) => r.json(),
    verifyPage: (r) => r.json(),
  });
  const request = (value: unknown) =>
    new Request("https://store.example.test", {
      method: "POST",
      body: JSON.stringify(value),
    });
  const event = (subject: string, currency: string, amountMinor: number) => ({
    eventId: "paid-" + subject,
    orderId: "order-" + subject,
    subject,
    version: 1,
    lifecycle: "active",
    status: "completed",
    currency,
    totalMinor: amountMinor,
    refundedMinor: 0,
    invoicePricing: {
      currency,
      lines: [{ label: "Item", kind: "item", quantity: "1", unitMinor: amountMinor, taxBps: 0 }],
    },
    settlements: [
      {
        externalId: "capture-" + subject,
        amountMinor,
        feeMinor: 100,
        taxMinor: 0,
        discountMinor: 0,
        occurredAt: "2026-01-01T00:00:00.000Z",
        refunds: [] as Array<{
          externalId: string;
          amountMinor: number;
          feeReturnedMinor: number;
          taxReversedMinor: number;
          discountReversedMinor: number;
          occurredAt: string;
        }>,
      },
    ],
  });
  const usd = event("usd", "USD", 6000),
    eur = event("eur", "EUR", 2000);
  const { scanId } = await adapter.getProgress();
  const page = { scanId, cursor: null, nextCursor: null, events: [usd, eur] };
  expect(await adapter.receivePage(request(page))).toMatchObject({ cursor: null });
  expect(await adapter.receivePage(request(page))).toMatchObject({ replayed: true });
  const orders = await listStoreOrders(site, connection.id);
  const usdId = orders.find((o) => o.orderId === "order-usd")?.invoiceId;
  const eurId = orders.find((o) => o.orderId === "order-eur")?.invoiceId;
  if (typeof usdId !== "string" || typeof eurId !== "string") {
    throw new Error("Missing linked invoice.");
  }
  expect((await getInvoiceLedger(site, usdId)).balance).toMatchObject({
    currency: "USD",
    appliedMinor: 6000,
  });
  expect((await getInvoiceLedger(site, eurId)).balance).toMatchObject({
    currency: "EUR",
    appliedMinor: 2000,
  });
  const refund = {
    ...usd,
    eventId: "refund-usd",
    version: 2,
    refundedMinor: 1000,
    settlements: [
      {
        ...usd.settlements[0]!,
        refunds: [
          {
            externalId: "refund-1",
            amountMinor: 1000,
            feeReturnedMinor: 25,
            taxReversedMinor: 0,
            discountReversedMinor: 0,
            occurredAt: "2026-01-02T00:00:00.000Z",
          },
        ],
      },
    ],
  };
  expect(await adapter.receiveEvent(request(refund))).toMatchObject({ state: "applied" });
  expect(await adapter.receiveEvent(request(refund))).toMatchObject({ replayed: true });
  expect(await adapter.receiveEvent(request({ ...usd, eventId: "old-usd" }))).toMatchObject({
    state: "stale",
  });
  expect((await getInvoiceLedger(site, usdId)).balance).toMatchObject({
    currency: "USD",
    appliedMinor: 5000,
    reversedMinor: 1000,
    feeMinor: 75,
    netMinor: 4925,
  });
  expect((await getInvoiceLedger(site, eurId)).balance).toMatchObject({
    currency: "EUR",
    appliedMinor: 2000,
  });
  expect(
    await adapter.receiveEvent(
      request({ ...refund, eventId: "omit", version: 3, settlements: undefined }),
    ),
  ).toMatchObject({ state: "pending" });
  expect(
    await adapter.receiveEvent(
      request({
        ...refund,
        eventId: "alter",
        version: 3,
        settlements: [{ ...refund.settlements[0], amountMinor: 5000 }],
      }),
    ),
  ).toMatchObject({ state: "pending" });
  await expect(
    adapter.receiveEvent(
      request({
        ...refund,
        eventId: "bad-total",
        version: 3,
        refundedMinor: 999,
      }),
    ),
  ).rejects.toThrow();
  await expect(
    adapter.receiveEvent(
      request({
        ...refund,
        eventId: "duplicate-evidence",
        version: 3,
        settlements: [refund.settlements[0], refund.settlements[0]],
      }),
    ),
  ).rejects.toThrow();
  await expect(
    adapter.receiveEvent(
      request({
        ...refund,
        eventId: "bad-breakdown",
        version: 3,
        settlements: [
          {
            ...refund.settlements[0],
            refunds: [
              {
                ...refund.settlements[0]!.refunds[0],
                feeReturnedMinor: 101,
              },
            ],
          },
        ],
      }),
    ),
  ).rejects.toThrow();
  // A provider reference cannot be applied to a different invoice. The whole effect rolls back.
  const duplicate = { ...usd, eventId: "duplicate-capture", orderId: "other-order" };
  await expect(adapter.receiveEvent(request(duplicate))).rejects.toThrow();
  expect((await listInvoices(site, contacts[0]!.id)).items).toHaveLength(1);
  expect(await listStoreOrders(site, connection.id)).toHaveLength(2);
  const controls = await getFeatureControls(site);
  const off = await updateFeatureControls(site, "staff", {
    key: "transactions",
    enabled: false,
    revision: controls.revision,
  });
  try {
    await expect(
      adapter.receiveEvent(
        request({
          ...usd,
          eventId: "disabled",
          orderId: "disabled-order",
          settlements: [{ ...usd.settlements[0], externalId: "disabled-capture" }],
        }),
      ),
    ).rejects.toMatchObject({ code: "FORBIDDEN" });
  } finally {
    await updateFeatureControls(site, "staff", {
      key: "transactions",
      enabled: true,
      revision: off.revision,
    });
  }
  expect((await listInvoices(site, contacts[0]!.id)).items).toHaveLength(1);
  for (const [version, lifecycle, state] of [
    [3, "trash", "deleted"],
    [4, "recover", "issued"],
    [5, "delete", "deleted"],
  ] as const) {
    const update = { ...refund, eventId: lifecycle, version, lifecycle };
    expect(await adapter.receiveEvent(request(update))).toMatchObject({ state: "applied" });
    expect(await adapter.receiveEvent(request(update))).toMatchObject({ replayed: true });
    expect(await getInvoice(site, usdId)).toMatchObject({ state });
    expect((await getInvoiceLedger(site, usdId)).balance).toMatchObject({
      appliedMinor: 5000,
      reversedMinor: 1000,
      feeMinor: 75,
      netMinor: 4925,
    });
  }
  await expect(
    recordReceipt(site, "staff", {
      invoiceId: usdId,
      source: "manual",
      externalId: "wrong-currency",
      currency: "EUR",
      amountMinor: 1,
      feeMinor: 0,
      taxMinor: 0,
      discountMinor: 0,
      occurredAt: "2026-01-01T00:00:00.000Z",
      status: "settled",
    }),
  ).rejects.toThrow();
});

import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { setupIncomingFixture } from "./fixtures/incoming.ts";
import { saveContact } from "../src/contacts.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import {
  bindStoreIdentity,
  createStoreConnection,
  createStoreSyncAdapter,
  saveStoreMapping,
  listStoreHistory,
} from "../src/store-sync.ts";
import { getInvoice, listInvoices } from "../src/invoices.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("issues one validated invoice and follows the linked order lifecycle", async () => {
  const site = "invoice-store";
  await updateFeatureControls(site, "staff", { key: "woo-sync", enabled: true, revision: 0 });
  const c = await createStoreConnection(site, "staff", { name: "Store", evidence: "store-proof" });
  const contact = await saveContact(
    { name: "Invoice buyer", email: "invoice-store@example.test" },
    "staff",
    undefined,
    site,
  );
  await bindStoreIdentity(site, "staff", c.id, {
    subject: "account",
    contactId: contact.id,
    evidence: "proof",
    attest: true,
  });
  await saveStoreMapping(site, "staff", c.id, {
    revision: 0,
    productEnabled: true,
    couponEnabled: true,
    copyBilling: false,
    copyShipping: false,
    productTags: {},
    couponTags: {},
    createInvoice: true,
  });
  const adapter = createStoreSyncAdapter({
    siteId: site,
    connectionId: c.id,
    verifyEvent: (r) => r.json(),
    verifyPage: (r) => r.json(),
  });
  const pricing = {
    currency: "USD",
    lines: [{ label: "Item", kind: "item", quantity: "1", unitMinor: 6000, taxBps: 0 }],
  };
  const event = {
    eventId: "paid",
    orderId: "order",
    subject: "account",
    version: 1,
    lifecycle: "active",
    status: "completed",
    currency: "USD",
    totalMinor: 6000,
    refundedMinor: 0,
    invoicePricing: pricing,
  };
  const req = (v: unknown) =>
    new Request("https://example.test", { method: "POST", body: JSON.stringify(v) });
  expect(
    await adapter.receiveEvent(req({ ...event, eventId: "mismatch", totalMinor: 5999 })),
  ).toMatchObject({ state: "pending" });
  expect((await listInvoices(site, contact.id)).items).toHaveLength(0);
  expect(await adapter.receiveEvent(req(event))).toMatchObject({ state: "applied" });
  expect(await adapter.receiveEvent(req(event))).toMatchObject({ replayed: true });
  const invoices = (await listInvoices(site, contact.id)).items;
  expect(invoices).toHaveLength(1);
  const id = invoices[0]!.id;
  const disabled = await updateFeatureControls(site, "staff", {
    key: "invbuilder",
    enabled: false,
    revision: 1,
  });
  await expect(
    adapter.receiveEvent(req({ ...event, eventId: "trash", version: 2, lifecycle: "trash" })),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  await updateFeatureControls(site, "staff", {
    key: "invbuilder",
    enabled: true,
    revision: disabled.revision,
  });
  expect(await getInvoice(site, id)).toMatchObject({ state: "issued" });
  await adapter.receiveEvent(req({ ...event, eventId: "trash", version: 2, lifecycle: "trash" }));
  expect(await getInvoice(site, id)).toMatchObject({ state: "deleted" });
  await adapter.receiveEvent(
    req({ ...event, eventId: "recover", version: 3, lifecycle: "recover" }),
  );
  expect(await getInvoice(site, id)).toMatchObject({ state: "issued" });
  await adapter.receiveEvent(
    req({ ...event, eventId: "delete", version: 4, lifecycle: "delete", refundedMinor: 1000 }),
  );
  expect(await getInvoice(site, id)).toMatchObject({ state: "deleted" });
  expect(await adapter.receiveEvent(req({ ...event, eventId: "late", version: 5 }))).toMatchObject({
    state: "stale",
  });
  expect((await listInvoices(site, contact.id)).items).toHaveLength(1);
  const history = await listStoreHistory(site, c.id, "order");
  expect(history.map((e) => e.refundDeltaMinor)).toEqual([0, 0, 0, 1000]);
});

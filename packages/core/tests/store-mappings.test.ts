import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { setupIncomingFixture } from "./fixtures/incoming.ts";
import { saveContact, getContact } from "../src/contacts.ts";
import { getContactTags, saveContactTag } from "../src/contact-tags.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import {
  bindStoreIdentity,
  createStoreConnection,
  createStoreSyncAdapter,
  saveStoreMapping,
} from "../src/store-sync.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("maps enabled tags and fills only empty address fields on new versions", async () => {
  const site = "mapping-test";
  await updateFeatureControls(site, "staff", { key: "woo-sync", enabled: true, revision: 0 });
  const connection = await createStoreConnection(site, "staff", {
    name: "Store",
    evidence: "connection",
  });
  const contact = await saveContact(
    { name: "Curated", email: "mapping@example.test", city: "Existing" },
    "staff",
    undefined,
    site,
  );
  const product = await saveContactTag(site, "staff", { label: "Product", revision: 0 });
  const coupon = await saveContactTag(site, "staff", { label: "Coupon", revision: 0 });
  await bindStoreIdentity(site, "staff", connection.id, {
    subject: "account",
    contactId: contact.id,
    evidence: "proof",
    attest: true,
  });
  await saveStoreMapping(site, "staff", connection.id, {
    revision: 0,
    productEnabled: true,
    couponEnabled: false,
    copyBilling: true,
    copyShipping: false,
    productTags: { sku1: product.id },
    couponTags: { promo: coupon.id },
  });
  const adapter = createStoreSyncAdapter({
    siteId: site,
    connectionId: connection.id,
    verifyEvent: (request) => request.json(),
    verifyPage: (request) => request.json(),
  });
  const event = {
    eventId: "event",
    orderId: "order",
    subject: "account",
    version: 1,
    lifecycle: "active",
    status: "completed",
    currency: "USD",
    totalMinor: 1000,
    refundedMinor: 0,
    products: ["sku1"],
    coupons: ["promo"],
    billingAddress: { city: "New", address1: "Street" },
    shippingAddress: { city: "Ship" },
  };
  const req = () =>
    new Request("https://example.test", { method: "POST", body: JSON.stringify(event) });
  expect(await adapter.receiveEvent(req())).toMatchObject({ state: "applied" });
  expect(await adapter.receiveEvent(req())).toMatchObject({ replayed: true });
  expect((await getContactTags(site, contact.id)).tags.map((t) => t.id)).toEqual([product.id]);
  expect(await getContact(contact.id, site)).toMatchObject({
    city: "Existing",
    address1: "Street",
  });
  expect((await getContact(contact.id, site)).secondaryCity).toBe("");
  await expect(
    saveStoreMapping(site, "staff", connection.id, {
      revision: 0,
      productEnabled: true,
      couponEnabled: true,
      copyBilling: false,
      copyShipping: false,
      productTags: {},
      couponTags: {},
    }),
  ).rejects.toThrow();
});

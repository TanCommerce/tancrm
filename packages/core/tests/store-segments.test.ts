import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { setupIncomingFixture } from "./fixtures/incoming.ts";
import { saveContact } from "../src/contacts.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { previewSegment } from "../src/contact-segments.ts";
import {
  bindStoreIdentity,
  createStoreConnection,
  createStoreSyncAdapter,
} from "../src/store-sync.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("segments verified store customers and counts without including unmatched contacts", async () => {
  const site = "store-segments";
  const controls = await updateFeatureControls(site, "staff", {
    key: "woo-sync",
    enabled: true,
    revision: 0,
  });
  const c = await createStoreConnection(site, "staff", { name: "Store", evidence: "proof" });
  const a = await saveContact(
    { name: "Segment A", email: "segment-a@example.test" },
    "staff",
    undefined,
    site,
  );
  const b = await saveContact(
    { name: "Segment B", email: "segment-b@example.test" },
    "staff",
    undefined,
    site,
  );
  const other = await saveContact(
    { name: "Segment C", email: "segment-c@example.test" },
    "staff",
    undefined,
    site,
  );
  for (const [subject, contactId] of [
    ["a", a.id],
    ["b", b.id],
  ]) {
    await bindStoreIdentity(site, "staff", c.id, {
      subject,
      contactId,
      evidence: "proof-" + subject,
      attest: true,
    });
  }
  const adapter = createStoreSyncAdapter({
    siteId: site,
    connectionId: c.id,
    verifyEvent: (r) => r.json(),
    verifyPage: (r) => r.json(),
  });
  const event = {
    eventId: "paid",
    orderId: "order",
    subject: "a",
    version: 1,
    lifecycle: "active",
    status: "completed",
    currency: "USD",
    totalMinor: 100,
    refundedMinor: 0,
  };
  const req = () =>
    new Request("https://example.test", { method: "POST", body: JSON.stringify(event) });
  await adapter.receiveEvent(req());
  await adapter.receiveEvent(req());
  const preview = (condition: object) =>
    previewSegment(site, { mode: "all", conditions: [{ ...condition, connectionId: c.id }] });
  expect(
    (await preview({ field: "storeCustomer", operator: "isTrue" })).items.map((v) => v.id).sort(),
  ).toEqual([a.id, b.id].sort());
  expect(
    (await preview({ field: "storeCustomer", operator: "isFalse" })).items.map((v) => v.id),
  ).toEqual([other.id]);
  expect(
    (await preview({ field: "storeOrderCount", operator: "equal", value: "0" })).items.map(
      (v) => v.id,
    ),
  ).toEqual([b.id]);
  expect(
    (
      await preview({ field: "storeOrderCount", operator: "range", value: "1", end: "2" })
    ).items.map((v) => v.id),
  ).toEqual([a.id]);
  for (const [operator, value, expected] of [
    ["greater", "0", [a.id]],
    ["less", "1", [b.id]],
    ["greaterEqual", "1", [a.id]],
    ["lessEqual", "0", [b.id]],
    ["notEqual", "0", [a.id]],
  ] as const) {
    expect(
      (await preview({ field: "storeOrderCount", operator, value })).items.map((v) => v.id),
    ).toEqual(expected);
  }
  expect(
    (await preview({ field: "storeOrderCount", operator: "range", value: "0", end: "1" })).total,
  ).toBe(2);
  await expect(
    preview({ field: "storeOrderCount", operator: "range", value: "2", end: "1" }),
  ).rejects.toThrow();
  await updateFeatureControls("other-site", "staff", {
    key: "woo-sync",
    enabled: true,
    revision: 0,
  });
  await expect(
    previewSegment("other-site", {
      mode: "all",
      conditions: [{ field: "storeCustomer", operator: "isTrue", connectionId: c.id }],
    }),
  ).rejects.toThrow();
  await updateFeatureControls(site, "staff", {
    key: "woo-sync",
    enabled: false,
    revision: controls.revision,
  });
  await expect(preview({ field: "storeCustomer", operator: "isTrue" })).rejects.toThrow();
});

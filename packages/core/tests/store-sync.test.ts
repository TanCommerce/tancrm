import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { setupIncomingFixture } from "./fixtures/incoming.ts";
import { saveContact } from "../src/contacts.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import {
  bindStoreIdentity,
  createStoreConnection,
  createStoreSyncAdapter,
  disconnectStore,
  listStoreOrders,
  startStoreScan,
} from "../src/store-sync.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("resumes pages, isolates identity conflicts and retains terminal order history", async () => {
  const site = "store-test";
  await updateFeatureControls(site, "staff", { key: "woo-sync", enabled: true, revision: 0 });
  const connection = await createStoreConnection(site, "staff", {
    name: "Store",
    evidence: "connection-1",
  });
  const a = await saveContact(
    { name: "A", email: "store-a@example.test" },
    "staff",
    undefined,
    site,
  );
  const b = await saveContact(
    { name: "B", email: "store-b@example.test" },
    "staff",
    undefined,
    site,
  );
  await bindStoreIdentity(site, "staff", connection.id, {
    subject: "account-a",
    contactId: a.id,
    evidence: "proof-a",
    attest: true,
  });
  await bindStoreIdentity(site, "staff", connection.id, {
    subject: "account-b",
    contactId: b.id,
    evidence: "proof-b",
    attest: true,
  });
  const adapter = createStoreSyncAdapter({
    siteId: site,
    connectionId: connection.id,
    verifyEvent: async (request) => {
      if (request.headers.get("authorization") !== "test") {
        throw Error();
      }
      return request.json();
    },
    verifyPage: async (request) => {
      if (request.headers.get("authorization") !== "test") {
        throw Error();
      }
      return request.json();
    },
  });
  const request = (body: unknown) =>
    new Request("https://example.test", {
      method: "POST",
      headers: { authorization: "test" },
      body: JSON.stringify(body),
    });
  const order = (eventId: string, orderId: string, subject: string, version = 1) => ({
    eventId,
    orderId,
    subject,
    version,
    lifecycle: "active",
    status: "completed",
    currency: "USD",
    totalMinor: 6000,
    refundedMinor: 0,
  });
  const first = order("event-a", "order-a", "account-a");
  const second = order("event-b", "order-b", "account-b");
  const conflict = {
    ...order("event-c", "order-c", "account-b"),
    additionalSubjects: ["account-a"],
  };
  expect(await adapter.receiveEvent(request(first))).toMatchObject({ state: "applied" });
  expect(await adapter.receiveEvent(request(first))).toMatchObject({ replayed: true });
  expect(await adapter.receiveEvent(request(conflict))).toMatchObject({ state: "pending" });
  const { scanId } = await adapter.getProgress();
  const page = { scanId, cursor: null, nextCursor: "next", events: [first, second, conflict] };
  expect(await adapter.receivePage(request(page))).toMatchObject({ cursor: "next" });
  expect(await adapter.receivePage(request(page))).toMatchObject({ replayed: true });
  expect(await adapter.getCheckpoint()).toBe("next");
  const third = order("event-d", "order-d", "account-a");
  await expect(
    adapter.receivePage(
      request({
        scanId,
        cursor: "next",
        nextCursor: null,
        events: [third, { ...first, status: "cancelled" }],
      }),
    ),
  ).rejects.toThrow();
  expect(await adapter.getCheckpoint()).toBe("next");
  expect(await adapter.receiveEvent(request(third))).toMatchObject({ replayed: true });
  const lastPage = { scanId, cursor: "next", nextCursor: null, events: [third] };
  expect(await adapter.receivePage(request(lastPage))).toMatchObject({ cursor: null });
  expect(await adapter.getProgress()).toMatchObject({ complete: true });
  const nextScan = await startStoreScan(site, "staff", connection.id, scanId);
  expect(nextScan.scanId).not.toBe(scanId);
  await expect(adapter.receivePage(request(lastPage))).rejects.toThrow();
  const refund = {
    ...first,
    eventId: "refund-a",
    version: 2,
    status: "refunded",
    refundedMinor: 1000,
  };
  await adapter.receiveEvent(request(refund));
  expect(await adapter.receiveEvent(request(refund))).toMatchObject({ replayed: true });
  await adapter.receiveEvent(
    request({ ...refund, eventId: "trash-a", version: 3, lifecycle: "trash" }),
  );
  await adapter.receiveEvent(
    request({ ...refund, eventId: "restore-a", version: 4, lifecycle: "recover" }),
  );
  await adapter.receiveEvent(
    request({ ...refund, eventId: "delete-a", version: 5, lifecycle: "delete" }),
  );
  expect(await adapter.receiveEvent(request({ ...first, eventId: "late-a" }))).toMatchObject({
    state: "stale",
  });
  expect(
    await adapter.receiveEvent(request({ ...first, eventId: "late-newer-a", version: 99 })),
  ).toMatchObject({ state: "stale" });
  const orders = await listStoreOrders(site, connection.id);
  expect(orders).toHaveLength(3);
  expect(orders.find((o) => o.orderId === "order-a")).toMatchObject({
    contactId: a.id,
    lifecycle: "delete",
    refundedMinor: 1000,
  });
  await disconnectStore(site, "staff", connection.id);
  await expect(adapter.receiveEvent(request(second))).rejects.toThrow();
  await expect(
    adapter.receiveEvent(new Request("https://example.test", { method: "POST", body: "{}" })),
  ).rejects.toThrow();
  await expect(listStoreOrders("other-site", connection.id)).rejects.toThrow();
});

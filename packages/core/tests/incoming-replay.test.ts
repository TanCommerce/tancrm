import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { onCmsEvent, getStorage } from "@tanstack/cms-core/server";
import { activityCollection } from "../src/incoming-model.ts";
import { item, setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;

beforeAll(async () => {
  fixture = await setupIncomingFixture();
});

afterAll(async () => {
  await fixture?.cleanup();
});

it("replays an identical source item and conflicts when its payload changes", async () => {
  const adapter = fixture.createAdapter();
  const before = await fixture.counts();
  const first = await adapter.receive(fixture.request(item("stable-key-001")));
  const replay = await adapter.receive(fixture.request(item("stable-key-001")));

  await expect(
    adapter.receive(
      fixture.request(item("stable-key-001", { summary: "Changed source payload." })),
    ),
  ).rejects.toMatchObject({ code: "CONFLICT" });
  const after = await fixture.counts();

  expect(first).toMatchObject({ disposition: "linked", replayed: false });
  expect(replay).toMatchObject({ disposition: "linked", replayed: true });
  expect(after.items).toHaveLength(before.items.length + 1);
  expect(after.activities).toHaveLength(before.activities.length + 1);
});

it("serializes simultaneous delivery into one incoming item and one activity", async () => {
  const adapter = fixture.createAdapter();
  const before = await fixture.counts();
  const results = await Promise.all([
    adapter.receive(fixture.request(item("concurrent-key-001"))),
    adapter.receive(fixture.request(item("concurrent-key-001"))),
  ]);
  const after = await fixture.counts();

  expect(results.filter((result) => !result.replayed)).toHaveLength(1);
  expect(results.filter((result) => result.replayed)).toHaveLength(1);
  expect(after.items).toHaveLength(before.items.length + 1);
  expect(after.activities).toHaveLength(before.activities.length + 1);
});

it("rechecks source state inside the atomic transaction before CRM lookups", async () => {
  let checks = 0;
  const adapter = fixture.createAdapter({
    getSourceState: () => {
      checks += 1;
      return checks === 1 ? "active" : "revoked";
    },
  });
  const before = await fixture.counts();

  await expect(
    adapter.receive(fixture.request(item("source-revoked-during-admission"))),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(checks).toBe(2);
  expect(await fixture.counts()).toEqual(before);
});

it("rolls back the incoming item when the linked activity write fails", async () => {
  const adapter = fixture.createAdapter();
  const storage = await getStorage();
  const before = await fixture.counts();
  const originalTransaction = storage.transaction.bind(storage);
  const transaction = vi.spyOn(storage, "transaction");

  transaction.mockImplementation(async (run) =>
    originalTransaction((tx) =>
      run(
        new Proxy(tx, {
          get(target, property, receiver) {
            if (property === "putDocument") {
              return async (...args: Parameters<typeof tx.putDocument>) => {
                await target.putDocument(...args);
                if (args[0].collection === activityCollection.name) {
                  throw new Error("Injected activity write failure.");
                }
              };
            }
            const value = Reflect.get(target, property, receiver) as unknown;
            return typeof value === "function" ? value.bind(target) : value;
          },
        }),
      ),
    ),
  );

  try {
    await expect(adapter.receive(fixture.request(item("rollback-key-001")))).rejects.toThrow(
      "Injected activity write failure.",
    );
  } finally {
    transaction.mockRestore();
  }

  expect(await fixture.counts()).toEqual(before);
});

it("replays the durable disposition after the storage connection is restarted", async () => {
  const adapter = fixture.createAdapter();
  const first = await adapter.receive(fixture.request(item("restart-key-001")));
  const beforeRestart = await fixture.counts();

  await fixture.restart();
  const replay = await fixture.createAdapter().receive(fixture.request(item("restart-key-001")));
  const afterRestart = await fixture.counts();

  expect(first.replayed).toBe(false);
  expect(replay).toMatchObject({ disposition: "linked", reason: "verified", replayed: true });
  expect(afterRestart).toEqual(beforeRestart);
});

it("isolates an identical key sent by an independently authenticated site", async () => {
  fixture.sourceStates.set("site-b", "active");
  const adapter = fixture.createAdapter();
  const before = await fixture.counts();

  const siteA = await adapter.receive(fixture.request(item("site-key-001")));
  const siteB = await adapter.receive(fixture.request(item("site-key-001"), { siteId: "site-b" }));
  const after = await fixture.counts();

  expect(siteA.disposition).toBe("linked");
  expect(siteB).toMatchObject({ disposition: "pending", reason: "unbound", replayed: false });
  expect(after.items).toHaveLength(before.items.length + 2);
  expect(after.activities).toHaveLength(before.activities.length + 1);
});

it("keeps CRM intake out of CMS document events and webhook delivery", async () => {
  const events: Array<unknown> = [];
  const unsubscribe = onCmsEvent((event) => events.push(event));
  try {
    const before = await fixture.counts();
    const result = await fixture
      .createAdapter()
      .receive(fixture.request(item("private-event-key-001")));
    const after = await fixture.counts();
    const storage = await getStorage();
    const outbox = await storage.claimEvents?.(new Date(Date.now() + 60_000).toISOString(), 100);

    expect(result.disposition).toBe("linked");
    expect(after.items).toHaveLength(before.items.length + 1);
    expect(after.activities).toHaveLength(before.activities.length + 1);
    expect(events).toEqual([]);
    expect(outbox ?? []).toEqual([]);
  } finally {
    unsubscribe();
  }
});

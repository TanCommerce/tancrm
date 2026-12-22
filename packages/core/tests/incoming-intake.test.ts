import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getContact } from "../src/contacts.ts";
import { item, setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;

beforeAll(async () => {
  fixture = await setupIncomingFixture();
});

afterAll(async () => {
  await fixture?.cleanup();
});

it("links one active verified subject and replays the stored disposition", async () => {
  const adapter = fixture.createAdapter();
  const before = await getContact(fixture.contactA.id, "site-a");
  const beforeCounts = await fixture.counts();
  const first = await adapter.receive(fixture.request(item("verified-001")));
  const replay = await adapter.receive(fixture.request(item("verified-001")));
  const after = await getContact(fixture.contactA.id, "site-a");
  const counts = await fixture.counts();

  expect(first).toMatchObject({ disposition: "linked", reason: "verified", replayed: false });
  expect(replay).toMatchObject({ disposition: "linked", reason: "verified", replayed: true });
  expect(counts.items).toHaveLength(beforeCounts.items.length + 1);
  expect(counts.activities).toHaveLength(beforeCounts.activities.length + 1);
  expect(counts.activities[0]?.doc.contactId).toBe(fixture.contactA.id);
  expect(after).toEqual(before);
  expect(first).not.toHaveProperty("contactId");
});

it("holds an email-only match for review without changing the contact", async () => {
  const adapter = fixture.createAdapter();
  const before = await getContact(fixture.contactA.id, "site-a");
  const grantsBefore = new Set(fixture.grants);
  const beforeCounts = await fixture.counts();
  const result = await adapter.receive(
    fixture.request(
      item("email-only-001", { subject: "unbound-subject", email: "a@example.test" }),
    ),
  );
  const after = await getContact(fixture.contactA.id, "site-a");
  const counts = await fixture.counts();

  expect(result).toMatchObject({ disposition: "pending", reason: "email-only", replayed: false });
  expect(counts.items).toHaveLength(beforeCounts.items.length + 1);
  expect(counts.activities).toHaveLength(beforeCounts.activities.length);
  expect(after).toEqual(before);
  expect(fixture.grants).toEqual(grantsBefore);
});

it("holds multiple identity subjects when they resolve to different contacts", async () => {
  const adapter = fixture.createAdapter();
  const beforeCounts = await fixture.counts();
  const result = await adapter.receive(
    fixture.request(item("contradictory-001", { additionalSubjects: ["subject-b"] })),
  );
  const counts = await fixture.counts();

  expect(result.disposition).toBe("pending");
  expect(counts.activities).toHaveLength(beforeCounts.activities.length);
  expect(counts.items).toHaveLength(beforeCounts.items.length + 1);
  expect(
    counts.items.some(
      (row) => row.doc.itemKey === "contradictory-001" && row.doc.disposition === "pending",
    ),
  ).toBe(true);
});

it("holds a verified link when the email belongs to another contact", async () => {
  const adapter = fixture.createAdapter();
  const beforeCounts = await fixture.counts();
  const result = await adapter.receive(
    fixture.request(item("reused-email-001", { email: "b@example.test" })),
  );
  const counts = await fixture.counts();

  expect(result).toMatchObject({ disposition: "pending", reason: "contradictory" });
  expect(counts.activities).toHaveLength(beforeCounts.activities.length);
});

it("does not automatically attach an item through a revoked identity link", async () => {
  const adapter = fixture.createAdapter();
  const beforeCounts = await fixture.counts();
  const result = await adapter.receive(
    fixture.request(item("revoked-001", { subject: "subject-revoked", email: "a@example.test" })),
  );
  const counts = await fixture.counts();

  expect(result).toMatchObject({ disposition: "pending", reason: "revoked" });
  expect(counts.activities).toHaveLength(beforeCounts.activities.length);
});

it("rejects an unauthenticated source before creating a CRM item", async () => {
  const adapter = fixture.createAdapter();
  const before = await fixture.counts();

  await expect(
    adapter.receive(fixture.request(item("forged-001"), { signed: false })),
  ).rejects.toThrow();
  expect(await fixture.counts()).toEqual(before);
});

it("rejects unknown or oversized normalized payloads without partial writes", async () => {
  const adapter = fixture.createAdapter();
  const before = await fixture.counts();

  await expect(
    adapter.receive(fixture.request({ ...item("unknown-001"), extra: "unrecognized" })),
  ).rejects.toThrow();
  await expect(
    adapter.receive(fixture.request(item("oversized-001", { summary: "x".repeat(4097) }))),
  ).rejects.toThrow();
  expect(await fixture.counts()).toEqual(before);
});

it("keeps authenticated source instances isolated when identifiers are reused", async () => {
  const firstAdapter = fixture.createAdapter();
  const secondAdapter = fixture.createAdapter({ sourceId: "imports", instanceId: "import-site-a" });
  const beforeCounts = await fixture.counts();
  const first = await firstAdapter.receive(fixture.request(item("same-key-001")));
  const second = await secondAdapter.receive(
    fixture.request(item("same-key-001", { subject: "import-subject" }), {
      sourceId: "imports",
    }),
  );
  const counts = await fixture.counts();

  expect(first.disposition).toBe("linked");
  expect(second.disposition).toBe("pending");
  expect(counts.items).toHaveLength(beforeCounts.items.length + 2);
  expect(counts.activities).toHaveLength(beforeCounts.activities.length + 1);
});

it("keeps unbound items pending without matching a contact by email", async () => {
  const adapter = fixture.createAdapter();
  const contactBefore = await getContact(fixture.contactB.id, "site-a");
  const beforeCounts = await fixture.counts();
  const result = await adapter.receive(
    fixture.request(
      item("unbound-001", { subject: "new-source-person", email: "nobody@example.test" }),
    ),
  );
  const counts = await fixture.counts();

  expect(result).toMatchObject({ disposition: "pending", reason: "unbound", replayed: false });
  expect(counts.items).toHaveLength(beforeCounts.items.length + 1);
  expect(counts.activities).toHaveLength(beforeCounts.activities.length);
  expect(await getContact(fixture.contactB.id, "site-a")).toEqual(contactBefore);
});

it("rejects malformed requests and unregistered source instances before private lookup", async () => {
  const beforeCounts = await fixture.counts();
  const malformed = new Request("https://host.example.test/incoming/forms", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-test-source-signature": "accepted:forms",
      "x-test-resolved-site": "site-a",
    },
    body: "{not-json",
  });
  const unregistered = fixture.createAdapter({
    sourceId: "unknown-source",
    instanceId: "unknown-instance",
    getSourceState: () => "revoked",
  });

  await expect(fixture.createAdapter().receive(malformed)).rejects.toMatchObject({
    code: "FORBIDDEN",
  });
  await expect(
    unregistered.receive(fixture.request(item("unregistered-001"), { sourceId: "unknown-source" })),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  expect(await fixture.counts()).toEqual(beforeCounts);
});

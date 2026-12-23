import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getStorage, onCmsEvent } from "@tanstack/cms-core/server";
import { getContact } from "../src/contacts.ts";
import { setupIncomingReviewFixture } from "./fixtures/incoming-review.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingReviewFixture>>;

beforeAll(async () => {
  fixture = await setupIncomingReviewFixture();
});

afterAll(async () => {
  await fixture?.cleanup();
});

const staff = { userId: "reviewer", cmsRole: "test_both" };

it("lists and inspects only pending items in the current site with a sanitized projection", async () => {
  fixture.setGrants(staff.userId, ["read"]);
  const currentSiteItem = await fixture.createPending("review-list-site-a");
  const otherSiteItem = await fixture.createPending("review-list-site-b", {}, "site-b");

  const response = await fixture.call("tancrmListIncoming", { limit: 20, offset: 0 }, staff);
  expect(response.status).toBe(200);
  const body = (await response.json()) as {
    result: { items: Array<Record<string, unknown>>; hasMore: boolean };
  };
  expect(body.result.items).toHaveLength(1);
  expect(body.result.items[0]).toMatchObject({
    id: currentSiteItem,
    sourceId: "forms",
    disposition: "pending",
    reason: "email-only",
  });
  expect(body.result.items[0]).not.toHaveProperty("email");
  expect(body.result.items[0]).not.toHaveProperty("payloadDigest");

  const detail = await fixture.call("tancrmGetIncoming", { id: currentSiteItem }, staff);
  expect(detail.status).toBe(200);
  const detailBody = (await detail.json()) as { result: Record<string, unknown> };
  expect(detailBody.result).toMatchObject({ id: currentSiteItem, disposition: "pending" });
  expect(detailBody.result).not.toHaveProperty("payloadDigest");
  expect(detailBody.result).not.toHaveProperty("activityId");
  expect(detailBody.result).not.toHaveProperty("contactId");

  const crossSite = await fixture.call("tancrmGetIncoming", { id: otherSiteItem }, staff);
  expect(crossSite.status).toBe(404);
  expect(await crossSite.text()).not.toContain("site-b");
});

it("links a pending item once with attributed review and an unchanged contact", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const id = await fixture.createPending("review-link-once");
  const contactBefore = await getContact(fixture.contactB.id, "site-a");
  const before = await fixture.snapshot();
  const input = {
    id,
    action: "link",
    contactId: fixture.contactB.id,
    reason: "Staff verified the person against the submitted record.",
  };

  const first = await fixture.call("tancrmResolveIncoming", input, staff);
  const replay = await fixture.call("tancrmResolveIncoming", input, staff);
  expect(first.status).toBe(200);
  expect(replay.status).toBe(200);
  const result = (await replay.json()) as { result: Record<string, unknown> };
  expect(result.result).toMatchObject({
    id,
    disposition: "linked",
    reviewDecision: {
      action: "link",
      actor: staff.userId,
      contactId: fixture.contactB.id,
      reason: input.reason,
    },
  });
  const after = await fixture.snapshot();
  expect(after.items).toHaveLength(before.items.length);
  expect(after.activities).toHaveLength(before.activities.length + 1);
  expect(after.activities.at(-1)?.doc.contactId).toBe(fixture.contactB.id);
  expect(await getContact(fixture.contactB.id, "site-a")).toEqual(contactBefore);
});

it("keeps staff review writes out of CMS document events", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const id = await fixture.createPending("review-no-cms-event");
  const events: Array<unknown> = [];
  const unsubscribe = onCmsEvent((event) => events.push(event));
  try {
    const response = await fixture.call(
      "tancrmResolveIncoming",
      { id, action: "dismiss", reason: "No document event should contain this item." },
      staff,
    );
    expect(response.status).toBe(200);
    expect(events).toEqual([]);
    const storage = await getStorage();
    expect(await storage.claimEvents?.(new Date(Date.now() + 60_000).toISOString(), 100)).toEqual(
      [],
    );
  } finally {
    unsubscribe();
  }
});

it("dismisses a pending item durably without creating an activity", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const id = await fixture.createPending("review-dismiss");
  const before = await fixture.snapshot();
  const input = { id, action: "dismiss", reason: "Not a customer request." };

  const first = await fixture.call("tancrmResolveIncoming", input, staff);
  const replay = await fixture.call("tancrmResolveIncoming", input, staff);
  expect(first.status).toBe(200);
  expect(replay.status).toBe(200);
  const after = await fixture.snapshot();
  const item = after.items.find((row) => row.id === id);
  expect(item?.doc).toMatchObject({ disposition: "dismissed" });
  expect(item?.doc.reviewDecision).toMatchObject({ action: "dismiss", actor: staff.userId });
  expect(after.activities).toHaveLength(before.activities.length);
});

it("rejects changed decisions and inactive contacts without partial writes", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const id = await fixture.createPending("review-stale-decision");
  const first = await fixture.call(
    "tancrmResolveIncoming",
    { id, action: "link", contactId: fixture.contactA.id },
    staff,
  );
  expect(first.status).toBe(200);
  const afterDecision = await fixture.snapshot();
  const changed = await fixture.call(
    "tancrmResolveIncoming",
    { id, action: "link", contactId: fixture.contactB.id },
    staff,
  );
  expect(changed.status).toBe(409);
  expect(await fixture.snapshot()).toEqual(afterDecision);

  const inactiveContact = await fixture.createInactiveContact();
  const pendingId = await fixture.createPending("review-inactive-contact");
  const beforeInactiveDecision = await fixture.snapshot();
  const inactive = await fixture.call(
    "tancrmResolveIncoming",
    { id: pendingId, action: "link", contactId: inactiveContact.id },
    staff,
  );
  expect([403, 404, 409]).toContain(inactive.status);
  expect(await fixture.snapshot()).toEqual(beforeInactiveDecision);

  const inactiveBindingContact = await fixture.createInactiveContact();
  await fixture.seedLink("inactive-bound-subject", inactiveBindingContact.id);
  const staleBindingItem = await fixture.createPending("review-stale-binding", {
    subject: "inactive-bound-subject",
  });
  const beforeStaleBinding = await fixture.snapshot();
  const staleBinding = await fixture.call(
    "tancrmResolveIncoming",
    { id: staleBindingItem, action: "link", contactId: fixture.contactB.id },
    staff,
  );
  expect(staleBinding.status).toBe(403);
  expect(await fixture.snapshot()).toEqual(beforeStaleBinding);
});

it("does not resolve an item whose source identity binding remains revoked", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  await fixture.seedLink("review-revoked-subject", fixture.contactA.id, "revoked");
  const id = await fixture.createPending("review-revoked-binding", {
    subject: "review-revoked-subject",
  });
  const before = await fixture.snapshot();
  const response = await fixture.call(
    "tancrmResolveIncoming",
    { id, action: "link", contactId: fixture.contactB.id },
    staff,
  );
  expect(response.status).toBe(403);
  expect(await fixture.snapshot()).toEqual(before);
});

it("denies review after source revocation and on a same-session grant revocation", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const revokedId = await fixture.createPending("review-revoked-source");
  fixture.sourceStates.set("site-a", "revoked");
  const beforeRevoked = await fixture.snapshot();
  const revoked = await fixture.call(
    "tancrmResolveIncoming",
    { id: revokedId, action: "link", contactId: fixture.contactA.id },
    staff,
  );
  expect(revoked.status).toBe(403);
  expect(await fixture.snapshot()).toEqual(beforeRevoked);
  fixture.sourceStates.set("site-a", "active");

  const currentId = await fixture.createPending("review-grant-revocation");
  expect((await fixture.call("tancrmListIncoming", {}, staff)).status).toBe(200);
  fixture.setGrants(staff.userId, ["write"]);
  const deniedRead = await fixture.call("tancrmGetIncoming", { id: currentId }, staff);
  const deniedWrite = await fixture.call(
    "tancrmResolveIncoming",
    { id: currentId, action: "dismiss" },
    staff,
  );
  expect([401, 403]).toContain(deniedRead.status);
  expect([401, 403]).toContain(deniedWrite.status);
  expect(await deniedRead.json()).toEqual({
    error: { code: "FORBIDDEN", message: "CRM staff access required." },
  });
  expect(await deniedWrite.json()).toEqual({
    error: { code: "FORBIDDEN", message: "CRM staff access required." },
  });
});

it("requires the complete current CMS and CRM permission matrix for every review action", async () => {
  const cmsRoles = [
    { name: "none", role: "test_none", read: false, write: false },
    { name: "read", role: "test_read", read: true, write: false },
    { name: "write", role: "test_write", read: false, write: true },
    { name: "both", role: "test_both", read: true, write: true },
  ] as const;
  const crmGrants = [
    { name: "none", actions: [], read: false, write: false },
    { name: "read", actions: ["read"], read: true, write: false },
    { name: "write", actions: ["write"], read: false, write: true },
    { name: "both", actions: ["read", "write"], read: true, write: true },
  ] as const;

  for (const cms of cmsRoles) {
    for (const crm of crmGrants) {
      const userId = `matrix-${cms.name}-${crm.name}`;
      const options = { userId, cmsRole: cms.role };
      fixture.setGrants(userId, crm.actions);
      const id = await fixture.createPending(`matrix-${cms.name}-${crm.name}`);
      const before = await fixture.snapshot();
      const list = await fixture.call("tancrmListIncoming", { limit: 20, offset: 0 }, options);
      const detail = await fixture.call("tancrmGetIncoming", { id }, options);
      const resolve = await fixture.call(
        "tancrmResolveIncoming",
        { id, action: "dismiss", reason: "Matrix test." },
        options,
      );
      const canRead = cms.read && crm.read;
      const canWrite = canRead && cms.write && crm.write;

      expect(list.status === 200).toBe(canRead);
      expect(detail.status === 200).toBe(canRead);
      expect(resolve.status === 200).toBe(canWrite);
      if (!canRead) {
        expect(await list.text()).not.toContain("a@example.test");
        expect(await detail.text()).not.toContain("a@example.test");
      }
      if (!canWrite) {
        expect(await fixture.snapshot()).toEqual(before);
      }
    }
  }
});

it("rejects unknown input and hides missing or cross-site item existence", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const id = await fixture.createPending("review-safe-errors");
  const unknownField = await fixture.call(
    "tancrmGetIncoming",
    { id, email: "a@example.test" },
    staff,
  );
  const missing = await fixture.call("tancrmGetIncoming", { id: crypto.randomUUID() }, staff);
  const otherSite = await fixture.call("tancrmGetIncoming", { id }, { ...staff, siteId: "site-b" });
  expect(unknownField.status).toBe(400);
  expect(missing.status).toBe(404);
  expect(otherSite.status).toBe(404);
  expect(await missing.text()).not.toContain(id);
  expect(await otherSite.text()).not.toContain(id);
});

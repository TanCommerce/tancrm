import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getCmsConfig } from "@tanstack/cms-core";
import { createIncomingSourceAdapter } from "../src/server.ts";
import { getContact } from "../src/contacts.ts";
import { setupIncomingReviewFixture } from "./fixtures/incoming-review.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingReviewFixture>>;

beforeAll(async () => {
  fixture = await setupIncomingReviewFixture();
});

afterAll(async () => {
  await fixture?.cleanup();
});

const staff = { userId: "identity-owner", cmsRole: "test_both" };

function createInput(contactId: string) {
  return { sourceId: "forms", instanceId: "forms-site-a", contactId };
}

it("creates one verified source identity, replays it and rejects competing ownership", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const before = await fixture.snapshot();
  const contactBefore = await getContact(fixture.contactA.id, "site-a");
  const input = createInput(fixture.contactA.id);
  const proof = { ...staff, proofSubject: "verified-person-001" };

  const first = await fixture.call("tancrmCreateIdentityLink", input, proof);
  const replay = await fixture.call("tancrmCreateIdentityLink", input, proof);
  expect(first.status).toBe(200);
  expect(replay.status).toBe(200);
  const firstResult = (await first.json()) as { result: Record<string, unknown> };
  const replayResult = (await replay.json()) as { result: Record<string, unknown> };
  expect(firstResult.result).toMatchObject({
    siteId: "site-a",
    sourceId: "forms",
    instanceId: "forms-site-a",
    subject: "verified-person-001",
    contactId: fixture.contactA.id,
    proofType: "fixture-source-proof",
    verifierId: "fixture-verifier",
    state: "active",
    createdBy: staff.userId,
  });
  expect(replayResult.result.id).toBe(firstResult.result.id);
  expect(await fixture.snapshot()).toMatchObject({
    links: [...before.links, expect.objectContaining({ id: firstResult.result.id })],
    items: before.items,
    activities: before.activities,
  });
  expect(await getContact(fixture.contactA.id, "site-a")).toEqual(contactBefore);

  const conflict = await fixture.call(
    "tancrmCreateIdentityLink",
    createInput(fixture.contactB.id),
    proof,
  );
  expect(conflict.status).toBe(409);
  expect(await fixture.snapshot()).toMatchObject({
    links: [...before.links, expect.objectContaining({ id: firstResult.result.id })],
  });
});

it("rejects unverified, revoked-source, malformed and caller-asserted identity proof", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const before = await fixture.snapshot();
  const input = createInput(fixture.contactA.id);
  const unverified = await fixture.call("tancrmCreateIdentityLink", input, {
    ...staff,
    proofSubject: "forged-subject",
    proofSigned: false,
  });
  expect(unverified.status).toBe(403);

  const expired = await fixture.call("tancrmCreateIdentityLink", input, {
    ...staff,
    proofSubject: "expired-proof-subject",
    proofExpired: true,
  });
  const ambiguous = await fixture.call("tancrmCreateIdentityLink", input, {
    ...staff,
    proofSubject: "ambiguous-proof-subject",
    proofAmbiguous: true,
  });
  const crossSite = await fixture.call("tancrmCreateIdentityLink", input, {
    ...staff,
    siteId: "site-b",
    proofSubject: "cross-site-proof-subject",
  });
  expect(expired.status).toBe(403);
  expect(ambiguous.status).toBe(403);
  expect(crossSite.status).toBe(403);

  const assertedSubject = await fixture.call(
    "tancrmCreateIdentityLink",
    { ...input, subject: "browser-asserted-subject" },
    { ...staff, proofSubject: "verified-subject" },
  );
  expect(assertedSubject.status).toBe(400);

  const revokedInput = {
    sourceId: "forms",
    instanceId: "forms-site-a",
    contactId: fixture.contactA.id,
  };
  fixture.sourceStates.set("site-a", "revoked");
  const revoked = await fixture.call("tancrmCreateIdentityLink", revokedInput, {
    ...staff,
    proofSubject: "revoked-source-subject",
  });
  fixture.sourceStates.set("site-a", "active");
  expect(revoked.status).toBe(403);
  expect(await fixture.snapshot()).toEqual(before);
});

it("requires both current CMS and CRM grants before identity proof is evaluated", async () => {
  const before = await fixture.snapshot();
  for (const [cmsRole, actions] of [
    ["test_none", []],
    ["test_read", ["read"]],
    ["test_write", ["write"]],
  ] as const) {
    const userId = `identity-denied-${cmsRole}`;
    fixture.setGrants(userId, actions);
    const denied = await fixture.call(
      "tancrmCreateIdentityLink",
      createInput(fixture.contactA.id),
      { userId, cmsRole, proofSubject: `should-not-verify-${cmsRole}` },
    );
    expect([401, 403]).toContain(denied.status);
    expect(await denied.text()).not.toContain(`should-not-verify-${cmsRole}`);
  }
  expect(await fixture.snapshot()).toEqual(before);
});

it("rechecks source state under the binding transaction lock", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  let checks = 0;
  fixture.setSourceStateResolver(() => {
    checks += 1;
    return checks === 1 ? "active" : "revoked";
  });
  const before = await fixture.snapshot();
  const response = await fixture.call(
    "tancrmCreateIdentityLink",
    createInput(fixture.contactA.id),
    { ...staff, proofSubject: "revoked-before-commit" },
  );
  fixture.setSourceStateResolver(({ siteId }) => fixture.sourceStates.get(siteId));
  expect(response.status).toBe(403);
  expect(checks).toBe(2);
  expect(await fixture.snapshot()).toEqual(before);
});

it("revokes a binding with attribution and permits a separately verified reassignment", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const subject = "reassignment-subject-001";
  const created = await fixture.call("tancrmCreateIdentityLink", createInput(fixture.contactA.id), {
    ...staff,
    proofSubject: subject,
  });
  expect(created.status).toBe(200);
  const createdResult = (await created.json()) as { result: { id: string } };
  const beforeRevoke = await fixture.snapshot();

  const revokeInput = { id: createdResult.result.id };
  const revoked = await fixture.call("tancrmRevokeIdentityLink", revokeInput, staff);
  const revokeReplay = await fixture.call("tancrmRevokeIdentityLink", revokeInput, staff);
  expect(revoked.status).toBe(200);
  expect(revokeReplay.status).toBe(200);
  const revokedResult = (await revokeReplay.json()) as {
    result: Record<string, unknown>;
  };
  expect(revokedResult.result).toMatchObject({
    id: createdResult.result.id,
    state: "revoked",
    revokedBy: staff.userId,
    revokedAt: expect.any(String),
  });
  expect((await fixture.snapshot()).links).toHaveLength(beforeRevoke.links.length);

  const rebound = await fixture.call("tancrmCreateIdentityLink", createInput(fixture.contactB.id), {
    ...staff,
    proofSubject: subject,
  });
  expect(rebound.status).toBe(200);
  const reboundResult = (await rebound.json()) as { result: Record<string, unknown> };
  expect(reboundResult.result).toMatchObject({
    subject,
    contactId: fixture.contactB.id,
    state: "active",
    createdBy: staff.userId,
  });
  expect(reboundResult.result.id).not.toBe(createdResult.result.id);
  const afterRebind = await fixture.snapshot();
  expect(afterRebind.links).toHaveLength(beforeRevoke.links.length + 1);
  expect(
    afterRebind.links.filter((row) => row.doc.subject === subject).map((row) => row.doc.state),
  ).toEqual(["revoked", "active"]);
});

it("serializes intake with binding revocation", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const subject = "intake-revoke-race-subject";
  const created = await fixture.call("tancrmCreateIdentityLink", createInput(fixture.contactA.id), {
    ...staff,
    proofSubject: subject,
  });
  expect(created.status).toBe(200);
  const link = (await created.json()) as { result: { id: string } };
  const adapter = createIncomingSourceAdapter({
    sourceId: "forms",
    instanceId: "forms-site-a",
    verifyRequest: async (request) => {
      if (request.headers.get("x-test-source-signature") !== "accepted") {
        throw new Error("invalid source signature");
      }
      return {
        ...((await request.json()) as Record<string, unknown>),
        siteId: "site-a",
      };
    },
    getSourceState: ({ siteId }) => fixture.sourceStates.get(siteId) ?? "revoked",
  });
  const before = await fixture.snapshot();
  const receive = adapter.receive(
    new Request("https://host.example.test/incoming/forms", {
      method: "POST",
      headers: { "content-type": "application/json", "x-test-source-signature": "accepted" },
      body: JSON.stringify({
        itemKey: "intake-revoke-race-item",
        subject,
        activityKind: "enquiry",
        summary: "Concurrent source event.",
      }),
    }),
  );
  const revoke = fixture.call("tancrmRevokeIdentityLink", { id: link.result.id }, staff);
  const [received, revoked] = await Promise.all([receive, revoke]);
  expect(revoked.status).toBe(200);
  const after = await fixture.snapshot();
  const raceItem = after.items.find((row) => row.doc.itemKey === "intake-revoke-race-item");
  const raceActivity = after.activities.find((row) => row.doc.incomingId === raceItem?.id);
  const revokedLink = after.links.find((row) => row.id === link.result.id);
  expect(revokedLink?.doc.state).toBe("revoked");
  if (received.disposition === "linked") {
    expect(raceActivity?.doc.contactId).toBe(fixture.contactA.id);
    expect((raceActivity?.doc.receivedAt as string) <= (revokedLink?.doc.revokedAt as string)).toBe(
      true,
    );
  } else {
    expect(received.disposition).toBe("pending");
    expect(raceActivity).toBeUndefined();
  }
  expect(after.items).toHaveLength(before.items.length + 1);
});

it("keeps source history with A when A's former email is assigned to B", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const subject = "email-reuse-subject-001";
  const bindingResponse = await fixture.call(
    "tancrmCreateIdentityLink",
    createInput(fixture.contactA.id),
    { ...staff, proofSubject: subject },
  );
  expect(bindingResponse.status).toBe(200);
  const binding = (await bindingResponse.json()) as { result: { id: string } };
  const grantResponse = await fixture.call(
    "tancrmCreatePortalGrant",
    { contactId: fixture.contactA.id, principalRef: "host-principal-email-reuse-a" },
    staff,
  );
  expect(grantResponse.status).toBe(200);
  const grant = (await grantResponse.json()) as { result: { id: string } };
  const consentResponse = await fixture.call(
    "tancrmRecordMarketingConsent",
    {
      contactId: fixture.contactA.id,
      eventKey: "email-reuse-consent-a",
      purpose: "product-updates",
      channel: "email",
      decision: "granted",
      occurredAt: "2026-12-21T17:00:00.000Z",
      evidenceRef: "evidence:email-reuse-a",
    },
    staff,
  );
  expect(consentResponse.status).toBe(200);
  const consent = (await consentResponse.json()) as { result: { id: string } };
  const contactA = await getContact(fixture.contactA.id, "site-a");
  const moved = await fixture.call(
    "tancrmUpdateContact",
    { ...contactA, email: "a-new@example.test" },
    staff,
  );
  expect(moved.status).toBe(200);
  const contactB = await getContact(fixture.contactB.id, "site-a");
  const reused = await fixture.call(
    "tancrmUpdateContact",
    { ...contactB, email: contactA.email },
    staff,
  );
  expect(reused.status).toBe(200);
  const beforeIncoming = await fixture.snapshot();
  const adapter = createIncomingSourceAdapter({
    sourceId: "forms",
    instanceId: "forms-site-a",
    verifyRequest: async (request) => {
      if (request.headers.get("x-test-source-signature") !== "accepted") {
        throw new Error("invalid source signature");
      }
      return { ...((await request.json()) as Record<string, unknown>), siteId: "site-a" };
    },
    getSourceState: ({ siteId }) => fixture.sourceStates.get(siteId) ?? "revoked",
  });
  const requestFor = (itemKey: string, email?: string) =>
    adapter.receive(
      new Request("https://host.example.test/incoming/forms", {
        method: "POST",
        headers: { "content-type": "application/json", "x-test-source-signature": "accepted" },
        body: JSON.stringify({
          itemKey,
          subject,
          activityKind: "store-event",
          summary: "Synthetic email-reuse activity.",
          ...(email ? { email } : null),
        }),
      }),
    );

  const conflictingEmail = await requestFor("email-reuse-conflict", contactA.email);
  const verifiedWithoutEmail = await requestFor("email-reuse-verified");
  const afterIncoming = await fixture.snapshot();
  const rows = afterIncoming.items.filter(
    (row) =>
      row.doc.itemKey === "email-reuse-conflict" || row.doc.itemKey === "email-reuse-verified",
  );
  const activities = afterIncoming.activities.filter((row) =>
    rows.some((item) => item.id === row.doc.incomingId),
  );
  expect(conflictingEmail).toMatchObject({ disposition: "pending", reason: "contradictory" });
  expect(verifiedWithoutEmail).toMatchObject({ disposition: "linked", reason: "verified" });
  expect(activities).toHaveLength(1);
  expect(activities[0]?.doc.contactId).toBe(fixture.contactA.id);
  expect(afterIncoming.links.find((row) => row.id === binding.result.id)?.doc).toMatchObject({
    contactId: fixture.contactA.id,
    state: "active",
  });
  expect(await getContact(fixture.contactA.id, "site-a")).toMatchObject({
    id: fixture.contactA.id,
    email: "a-new@example.test",
  });
  expect(await getContact(fixture.contactB.id, "site-a")).toMatchObject({
    id: fixture.contactB.id,
    email: contactA.email,
  });
  expect(afterIncoming.a).toEqual(beforeIncoming.a);
  expect(afterIncoming.b).toEqual(beforeIncoming.b);
  const grantA = await fixture.call(
    "tancrmListPortalGrants",
    { contactId: fixture.contactA.id },
    staff,
  );
  const grantB = await fixture.call(
    "tancrmListPortalGrants",
    { contactId: fixture.contactB.id },
    staff,
  );
  const consentA = await fixture.call(
    "tancrmListMarketingConsentEvents",
    { contactId: fixture.contactA.id },
    staff,
  );
  const consentB = await fixture.call(
    "tancrmListMarketingConsentEvents",
    { contactId: fixture.contactB.id },
    staff,
  );
  expect(grantA.status).toBe(200);
  expect(grantB.status).toBe(200);
  expect(consentA.status).toBe(200);
  expect(consentB.status).toBe(200);
  expect((await grantA.json()).result.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: grant.result.id, contactId: fixture.contactA.id }),
    ]),
  );
  expect((await grantB.json()).result.items).toEqual([]);
  expect((await consentA.json()).result.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: consent.result.id, contactId: fixture.contactA.id }),
    ]),
  );
  expect((await consentB.json()).result.items).toEqual([]);
  const collections = Object.keys(getCmsConfig().collections);
  expect(collections).toContain("tancrm_portal_grant");
  expect(collections).toContain("tancrm_marketing_consent");
});

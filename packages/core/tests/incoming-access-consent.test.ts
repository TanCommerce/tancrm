import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getStorage, onCmsEvent } from "@tanstack/cms-core/server";
import { recordVerifiedMarketingConsent } from "../src/server.ts";
import { setupIncomingReviewFixture } from "./fixtures/incoming-review.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingReviewFixture>>;

beforeAll(async () => {
  fixture = await setupIncomingReviewFixture();
});

afterAll(async () => {
  await fixture?.cleanup();
});

const staff = { userId: "consent-owner", cmsRole: "test_both" };
const evidence = {
  purpose: "product-updates",
  channel: "email",
  decision: "granted",
  occurredAt: "2026-12-21T17:00:00.000Z",
  evidenceRef: "evidence:form-receipt-001",
};

async function count(collection: string) {
  const storage = await getStorage();
  return (await storage.queryDocuments({ collections: [collection], limit: 100 })).total;
}

it("creates private portal grants and evidence-backed append-only consent events idempotently", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const grantInput = { contactId: fixture.contactA.id, principalRef: "host-principal-a" };
  const grant = await fixture.call("tancrmCreatePortalGrant", grantInput, staff);
  expect(grant.status).toBe(200);
  const grantBody = (await grant.json()) as { result: { id: string; contactId: string } };
  expect(grantBody.result.contactId).toBe(fixture.contactA.id);

  const grantReplay = await fixture.call("tancrmCreatePortalGrant", grantInput, staff);
  expect(grantReplay.status).toBe(200);
  expect((await grantReplay.json()).result.id).toBe(grantBody.result.id);

  const consentInput = {
    contactId: fixture.contactA.id,
    eventKey: "staff-request-001",
    ...evidence,
  };
  const consent = await fixture.call("tancrmRecordMarketingConsent", consentInput, staff);
  expect(consent.status).toBe(200);
  const consentBody = (await consent.json()) as { result: { id: string; contactId: string } };
  expect(consentBody.result.contactId).toBe(fixture.contactA.id);

  const consentReplay = await fixture.call("tancrmRecordMarketingConsent", consentInput, staff);
  expect(consentReplay.status).toBe(200);
  expect((await consentReplay.json()).result.id).toBe(consentBody.result.id);

  const grants = await fixture.call(
    "tancrmListPortalGrants",
    { contactId: fixture.contactA.id },
    staff,
  );
  const consentEvents = await fixture.call(
    "tancrmListMarketingConsentEvents",
    { contactId: fixture.contactA.id },
    staff,
  );
  expect(grants.status).toBe(200);
  expect(consentEvents.status).toBe(200);
  expect((await grants.json()).result.items).toHaveLength(1);
  expect((await consentEvents.json()).result.items).toHaveLength(1);
});

it("keeps portal principal ownership explicit and attributes revocation", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const principalRef = "host-principal-reassignment";
  const first = await fixture.call(
    "tancrmCreatePortalGrant",
    { contactId: fixture.contactA.id, principalRef },
    staff,
  );
  expect(first.status).toBe(200);
  const firstGrant = (await first.json()).result as { id: string };

  const conflictingOwner = await fixture.call(
    "tancrmCreatePortalGrant",
    { contactId: fixture.contactB.id, principalRef },
    staff,
  );
  expect(conflictingOwner.status).toBe(409);

  const revoked = await fixture.call("tancrmRevokePortalGrant", { id: firstGrant.id }, staff);
  const revokeReplay = await fixture.call("tancrmRevokePortalGrant", { id: firstGrant.id }, staff);
  expect(revoked.status).toBe(200);
  expect(revokeReplay.status).toBe(200);
  expect((await revokeReplay.json()).result).toMatchObject({
    id: firstGrant.id,
    contactId: fixture.contactA.id,
    state: "revoked",
    revokedBy: staff.userId,
  });

  const reassigned = await fixture.call(
    "tancrmCreatePortalGrant",
    { contactId: fixture.contactB.id, principalRef },
    staff,
  );
  expect(reassigned.status).toBe(200);
  expect((await reassigned.json()).result).toMatchObject({
    contactId: fixture.contactB.id,
    state: "active",
  });
});

it("rejects changed consent replays without rewriting the append-only event", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const input = {
    contactId: fixture.contactA.id,
    eventKey: "consent-conflict-001",
    ...evidence,
  };
  const first = await fixture.call("tancrmRecordMarketingConsent", input, staff);
  expect(first.status).toBe(200);
  const event = (await first.json()).result as { id: string };
  const changed = await fixture.call(
    "tancrmRecordMarketingConsent",
    { ...input, decision: "withdrawn" },
    staff,
  );
  expect(changed.status).toBe(409);
  const listed = await fixture.call(
    "tancrmListMarketingConsentEvents",
    { contactId: fixture.contactA.id },
    staff,
  );
  expect((await listed.json()).result.items).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: event.id, decision: "granted", actorId: staff.userId }),
    ]),
  );
});

it("records consent only from verified source evidence linked to one active identity", async () => {
  const scope = { siteId: "site-a", sourceId: "forms", instanceId: "forms-site-a" };
  const request = () =>
    new Request("https://host.example.test/incoming/forms/consent", {
      method: "POST",
      headers: { "x-test-source-signature": "accepted:forms" },
    });
  const verifier =
    (decision: "granted" | "withdrawn" = "granted") =>
    (incomingRequest: Request) => {
      if (incomingRequest.headers.get("x-test-source-signature") !== "accepted:forms") {
        throw new Error("source authentication failed");
      }
      return {
        subject: "subject-a",
        eventKey: "form-consent-001",
        purpose: "product-updates",
        channel: "email",
        decision,
        occurredAt: evidence.occurredAt,
        evidenceRef: "form-receipt-001",
      };
    };
  const sourceState = ({ siteId }: { siteId: string }) =>
    fixture.sourceStates.get(siteId) ?? "revoked";
  const first = await recordVerifiedMarketingConsent(request(), scope, verifier(), sourceState);
  const replay = await recordVerifiedMarketingConsent(request(), scope, verifier(), sourceState);
  expect(first).toMatchObject({ sourceId: "forms", contactId: fixture.contactA.id });
  expect(first.actorId).toBeUndefined();
  expect(replay.id).toBe(first.id);

  await expect(
    recordVerifiedMarketingConsent(request(), scope, verifier("withdrawn"), sourceState),
  ).rejects.toMatchObject({ code: "CONFLICT" });

  const invalid = new Request("https://host.example.test/incoming/forms/consent", {
    method: "POST",
    headers: { "x-test-source-signature": "rejected" },
  });
  await expect(
    recordVerifiedMarketingConsent(invalid, scope, verifier(), sourceState),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });

  const noIdentity = (incomingRequest: Request) => ({
    ...verifier()(incomingRequest),
    subject: "unbound-source-person",
    eventKey: "form-consent-unbound",
  });
  await expect(
    recordVerifiedMarketingConsent(request(), scope, noIdentity, sourceState),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });

  const missingEvidence = (incomingRequest: Request) => {
    const verified = verifier()(incomingRequest) as Record<string, unknown>;
    const { evidenceRef: _evidenceRef, ...withoutEvidence } = verified;
    return withoutEvidence;
  };
  await expect(
    recordVerifiedMarketingConsent(request(), scope, missingEvidence, sourceState),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });

  await fixture.seedLink("subject-a", fixture.contactB.id);
  const ambiguous = (incomingRequest: Request) => ({
    ...verifier()(incomingRequest),
    eventKey: "form-consent-ambiguous",
  });
  await expect(
    recordVerifiedMarketingConsent(request(), scope, ambiguous, sourceState),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });

  fixture.sourceStates.set("site-a", "revoked");
  await expect(
    recordVerifiedMarketingConsent(request(), scope, verifier(), sourceState),
  ).rejects.toMatchObject({ code: "FORBIDDEN" });
  fixture.sourceStates.set("site-a", "active");

  const historicalSubject = "subject-with-long-revocation-history";
  for (let index = 1; index <= 51; index += 1) {
    await fixture.seedLink(
      historicalSubject,
      fixture.contactA.id,
      "revoked",
      "site-a",
      `00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`,
    );
  }
  await fixture.seedLink(
    historicalSubject,
    fixture.contactA.id,
    "active",
    "site-a",
    "ffffffff-ffff-4fff-8fff-ffffffffffff",
  );
  const longHistoryVerifier = (incomingRequest: Request) => ({
    ...verifier()(incomingRequest),
    subject: historicalSubject,
    eventKey: "form-consent-long-history",
  });
  const longHistoryEvent = await recordVerifiedMarketingConsent(
    request(),
    scope,
    longHistoryVerifier,
    sourceState,
  );
  expect(longHistoryEvent.contactId).toBe(fixture.contactA.id);
});

it("rejects consent without source evidence and keeps cross-site contacts private", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const beforeGrants = await count("tancrm_portal_grant");
  const beforeConsent = await count("tancrm_marketing_consent");

  const noEvidence = await fixture.call(
    "tancrmRecordMarketingConsent",
    {
      contactId: fixture.contactA.id,
      eventKey: "staff-request-no-evidence",
      purpose: "product-updates",
      channel: "email",
      decision: "granted",
      occurredAt: evidence.occurredAt,
    },
    staff,
  );
  expect(noEvidence.status).toBe(400);

  const otherSite = await fixture.call(
    "tancrmListPortalGrants",
    { contactId: fixture.contactA.id },
    { ...staff, siteId: "site-b" },
  );
  expect(otherSite.status).toBe(404);
  const otherSiteBody = await otherSite.json();
  expect(otherSiteBody).not.toHaveProperty("result");
  expect(JSON.stringify(otherSiteBody)).not.toContain(fixture.contactA.email);
  expect(await count("tancrm_portal_grant")).toBe(beforeGrants);
  expect(await count("tancrm_marketing_consent")).toBe(beforeConsent);
});

it("enforces both CMS and CRM grants for every read and write combination", async () => {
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
      const userId = `consent-matrix-${cms.name}-${crm.name}`;
      const options = { userId, cmsRole: cms.role };
      fixture.setGrants(userId, crm.actions);
      const beforeGrants = await count("tancrm_portal_grant");
      const beforeConsent = await count("tancrm_marketing_consent");
      const read = await fixture.call(
        "tancrmListMarketingConsentEvents",
        { contactId: fixture.contactA.id },
        options,
      );
      const grant = await fixture.call(
        "tancrmCreatePortalGrant",
        {
          contactId: fixture.contactA.id,
          principalRef: `host-principal-${cms.name}-${crm.name}`,
        },
        options,
      );
      const consent = await fixture.call(
        "tancrmRecordMarketingConsent",
        { contactId: fixture.contactA.id, eventKey: `matrix-${cms.name}-${crm.name}`, ...evidence },
        options,
      );
      const canRead = cms.read && crm.read;
      const canWrite = canRead && cms.write && crm.write;

      expect(read.status === 200).toBe(canRead);
      expect(grant.status === 200).toBe(canWrite);
      expect(consent.status === 200).toBe(canWrite);
      if (!canWrite) {
        expect(await count("tancrm_portal_grant")).toBe(beforeGrants);
        expect(await count("tancrm_marketing_consent")).toBe(beforeConsent);
      }
    }
  }
});

it("does not publish grant or consent data to CMS event handlers or webhook outbox", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const storage = await getStorage();
  const auditBefore = await storage.listAudit();
  const events: Array<unknown> = [];
  const unsubscribe = onCmsEvent((event) => events.push(event));
  try {
    const grant = await fixture.call(
      "tancrmCreatePortalGrant",
      { contactId: fixture.contactA.id, principalRef: "host-principal-event-test" },
      staff,
    );
    const consent = await fixture.call(
      "tancrmRecordMarketingConsent",
      { contactId: fixture.contactA.id, eventKey: "event-test", ...evidence },
      staff,
    );
    expect(grant.status).toBe(200);
    expect(consent.status).toBe(200);
    const grantResult = (await grant.json()).result as { id: string };
    const consentResult = (await consent.json()).result as { id: string; evidenceRef: string };
    expect(events).toEqual([]);
    expect(await storage.listAudit()).toEqual(auditBefore);
    expect(await storage.listRevisions("tancrm_portal_grant", grantResult.id)).toEqual([]);
    expect(await storage.listRevisions("tancrm_marketing_consent", consentResult.id)).toEqual([]);
    expect(await storage.claimEvents?.(new Date(Date.now() + 60_000).toISOString(), 100)).toEqual(
      [],
    );

    const genericList = await fixture.call(
      "listDocumentSummaries",
      {
        collection: "tancrm_portal_grant",
        search: consentResult.evidenceRef,
        offset: 0,
        limit: 50,
      },
      staff,
    );
    const genericGet = await fixture.call(
      "getDocument",
      { collection: "tancrm_marketing_consent", id: consentResult.id },
      staff,
    );
    const publicGet = await fixture.call(
      "get",
      { collection: "tancrm_marketing_consent", id: consentResult.id },
      staff,
    );
    const publicList = await fixture.call(
      "list",
      { collection: "tancrm_portal_grant", limit: 50, offset: 0 },
      staff,
    );
    expect(genericList.status).not.toBe(200);
    expect(genericGet.status).not.toBe(200);
    expect([200, 403, 404]).toContain(publicGet.status);
    expect([200, 403, 404]).toContain(publicList.status);
    expect(await genericList.text()).not.toContain(grantResult.id);
    const genericGetText = await genericGet.text();
    expect(genericGetText).not.toContain(consentResult.id);
    expect(genericGetText).not.toContain(consentResult.evidenceRef);
    expect(await publicGet.text()).not.toContain(consentResult.evidenceRef);
    expect(await publicList.text()).not.toContain(grantResult.id);
  } finally {
    unsubscribe();
  }
});

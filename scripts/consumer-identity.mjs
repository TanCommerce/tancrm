import assert from "node:assert/strict";

// The host callbacks below are synthetic. All CRM actions use installed public exports.
export async function verifyPackedIdentity({ post, requestOp, server, restart, setGrants }) {
  const a = await post("tancrmCreateContact", {
    name: "Identity A",
    email: "identity-a@consumer.example.test",
  });
  const b = await post("tancrmCreateContact", {
    name: "Identity B",
    email: "identity-b@consumer.example.test",
  });
  const proof = { "x-fixture-proof": "verified-subject-a" };
  const bindingInput = {
    sourceId: "fixture-source",
    instanceId: "fixture-instance",
    contactId: a.id,
  };
  const link = await post("tancrmCreateIdentityLink", bindingInput, proof);
  assert.equal((await post("tancrmCreateIdentityLink", bindingInput, proof)).id, link.id);
  const conflict = await requestOp(
    "tancrmCreateIdentityLink",
    { ...bindingInput, contactId: b.id },
    proof,
  );
  assert.equal(conflict.status, 409);
  const grant = await post("tancrmCreatePortalGrant", {
    contactId: a.id,
    principalRef: "fixture-principal",
  });
  const consent = await post("tancrmRecordMarketingConsent", {
    contactId: a.id,
    eventKey: "packed-identity-consent",
    purpose: "updates",
    channel: "email",
    decision: "granted",
    occurredAt: "2026-12-21T17:00:00.000Z",
    evidenceRef: "fixture:consent-a",
  });
  const moved = await post("tancrmUpdateContact", {
    ...a,
    email: "identity-new@consumer.example.test",
  });
  const reused = await post("tancrmUpdateContact", { ...b, email: a.email });
  assert.equal(moved.id, a.id);
  assert.equal(reused.id, b.id);
  const adapter = server.createIncomingSourceAdapter({
    sourceId: "fixture-source",
    instanceId: "fixture-instance",
    getSourceState: ({ siteId }) => (siteId === "consumer-site" ? "active" : "revoked"),
    verifyRequest: async (request) => {
      if (request.headers.get("x-fixture-source") !== "accepted") {
        throw new Error("Unverified source");
      }
      return { ...(await request.json()), siteId: "consumer-site" };
    },
  });
  function receive(itemKey, subject, email, signed = true) {
    return adapter.receive(
      new Request("https://consumer.example.test/incoming", {
        method: "POST",
        headers: signed ? { "x-fixture-source": "accepted" } : {},
        body: JSON.stringify({
          itemKey,
          subject,
          activityKind: "enquiry",
          summary: "Synthetic enquiry",
          ...(email ? { email } : null),
        }),
      }),
    );
  }
  assert.deepEqual(await receive("verified", "verified-subject-a"), {
    disposition: "linked",
    reason: "verified",
    replayed: false,
  });
  assert.deepEqual(await receive("conflict", "verified-subject-a", a.email), {
    disposition: "pending",
    reason: "contradictory",
    replayed: false,
  });
  assert.deepEqual(await receive("email-only", "unknown-subject", a.email), {
    disposition: "pending",
    reason: "email-only",
    replayed: false,
  });
  await assert.rejects(receive("forged", "verified-subject-a", undefined, false));
  await assert.rejects(receive("verified", "different-subject"));
  await restart();
  assert.deepEqual(await receive("verified", "verified-subject-a"), {
    disposition: "linked",
    reason: "verified",
    replayed: true,
  });
  for (const [contactId, expected] of [
    [a.id, 1],
    [b.id, 0],
  ]) {
    const timeline = await post("tancrmGetContactTimeline", { contactId, limit: 100 });
    const activities = timeline.items.filter(
      (item) => item.kind === "activity" && item.sourceId === "fixture-source",
    );
    assert.equal(activities.length, expected);
    assert.ok(activities.every((item) => item.contactId === contactId));
  }
  const pending = (await post("tancrmListIncoming", { limit: 100 })).items.find(
    (item) => item.sourceId === "fixture-source" && item.itemKey === "conflict",
  );
  assert.ok(pending);
  assert.equal((await post("tancrmGetIncoming", { id: pending.id })).reason, "contradictory");
  setGrants(["read"]);
  try {
    assert.equal(
      (await requestOp("tancrmResolveIncoming", { id: pending.id, action: "dismiss" })).status,
      403,
    );
  } finally {
    setGrants(["read", "write"]);
  }
  assert.equal(
    (await post("tancrmResolveIncoming", { id: pending.id, action: "dismiss" })).disposition,
    "dismissed",
  );
  assert.deepEqual(await receive("conflict", "verified-subject-a", a.email), {
    disposition: "dismissed",
    reason: "contradictory",
    replayed: true,
  });
  for (const [contactId, expected] of [
    [a.id, [grant.id]],
    [b.id, []],
  ]) {
    const grants = await post("tancrmListPortalGrants", { contactId });
    assert.deepEqual(
      grants.items.map((item) => item.id),
      expected,
    );
  }
  for (const [contactId, expected] of [
    [a.id, [consent.id]],
    [b.id, []],
  ]) {
    const events = await post("tancrmListMarketingConsentEvents", { contactId });
    assert.deepEqual(
      events.items.map((item) => item.id),
      expected,
    );
  }
  setGrants(["write"]);
  try {
    assert.equal((await requestOp("tancrmGetContact", { id: a.id })).status, 403);
    assert.equal((await requestOp("tancrmCreateIdentityLink", bindingInput, proof)).status, 403);
  } finally {
    setGrants(["read", "write"]);
  }
  await post("tancrmRevokeIdentityLink", { id: link.id });
  assert.deepEqual(await receive("after-revoke", "verified-subject-a"), {
    disposition: "pending",
    reason: "revoked",
    replayed: false,
  });
}

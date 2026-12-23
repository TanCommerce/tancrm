import assert from "node:assert/strict";

// Run against installed tarballs in the isolated consumer, with synthetic data only.
export async function verifyPackedWorkflows({ post, server }) {
  const today = new Date().toISOString().slice(0, 10);
  const tomorrow = new Date(Date.parse(today) + 86_400_000).toISOString().slice(0, 10);
  const range = { start: today, end: tomorrow };
  const growthBefore = await post("tancrmGetGrowthReport", range);
  const contact = await post("tancrmCreateContact", {
    name: "Packed financial client",
    email: "financial@consumer.example.test",
  });
  const contactId = contact.id;
  const growthAfter = await post("tancrmGetGrowthReport", range);
  assert.equal(growthAfter.total, growthBefore.total + 1);
  assert.equal(
    growthAfter.buckets.find((b) => b.date === today).count,
    (growthBefore.buckets.find((b) => b.date === today)?.count ?? 0) + 1,
  );
  const draft = await post("tancrmSaveProposalDraft", {
    key: crypto.randomUUID(),
    contactId,
    title: "Scope",
    content: "Work",
    pricing: {
      currency: "USD",
      lines: [{ label: "Work", kind: "item", quantity: "1", unitMinor: 10_000, taxBps: 0 }],
    },
  });
  const issued = await post("tancrmIssueProposal", { id: draft.id, revision: draft.revision });
  assert.equal(issued.state, "issued");
  assert.equal(
    (await post("tancrmIssueProposal", { id: draft.id, revision: draft.revision })).number,
    issued.number,
  );
  const pdf = await post("tancrmGetProposalPdf", { id: issued.id });
  assert.equal(Buffer.from(pdf.base64, "base64").subarray(0, 4).toString(), "%PDF");
  const grant = await post("tancrmCreatePortalGrant", { contactId, principalRef: "client-1" });
  const proof = { siteId: "consumer-site", principalId: "packed-client-1", grantId: grant.id };
  const request = (body) =>
    new Request("https://consumer.example.test/portal", {
      method: "POST",
      headers: { origin: "https://consumer.example.test", "content-type": "application/json" },
      body: JSON.stringify(body),
    });
  const accepted = await server.handleProposalAcceptance(
    request({ id: issued.id, revision: issued.revision }),
    { verifyIdentity: () => proof },
  );
  assert.equal(accepted.status, 200);
  const acceptedProposal = await accepted.json();
  assert.equal(acceptedProposal.state, "accepted");
  const profile = await server.handleClientPortalRequest(request({ action: "profile" }), {
    verifyIdentity: () => proof,
  });
  assert.equal(profile.status, 200);
  const originalProfile = await profile.json();
  assert.equal(originalProfile.id, contactId);
  const portal = (body, identity = proof) =>
    server.handleClientPortalRequest(request(body), { verifyIdentity: () => identity });
  const update = {
    action: "update-profile",
    revision: originalProfile.revision,
    fields: { city: "London" },
  };
  const updated = await portal(update);
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).city, "London");
  assert.equal((await portal(update)).status, 409);
  assert.equal(
    (await portal({ ...update, fields: { email: "other@consumer.example.test" } })).status,
    400,
  );
  assert.equal(
    (await portal({ action: "profile" }, { ...proof, principalId: "unbound" })).status,
    403,
  );

  const input = {
    key: crypto.randomUUID(),
    contactId,
    pricing: {
      currency: "USD",
      lines: [{ label: "Work", kind: "item", quantity: "1", unitMinor: 10_000, taxBps: 0 }],
    },
  };
  const linkedInput = { id: acceptedProposal.id, revision: acceptedProposal.revision };
  const [invoice, concurrent] = await Promise.all([
    post("tancrmIssueProposalInvoice", linkedInput),
    post("tancrmIssueProposalInvoice", linkedInput),
  ]);
  assert.equal(concurrent.id, invoice.id);
  assert.equal(invoice.proposalId, acceptedProposal.id);
  assert.equal(invoice.proposalRevision, acceptedProposal.revision);
  assert.equal((await post("tancrmIssueProposalInvoice", linkedInput)).id, invoice.id);
  const receipt = await post("tancrmRecordReceipt", {
    invoiceId: invoice.id,
    source: "manual",
    externalId: crypto.randomUUID(),
    currency: "USD",
    amountMinor: 6000,
    feeMinor: 100,
    taxMinor: 0,
    discountMinor: 0,
    occurredAt: "2026-12-20T12:00:00.000Z",
    status: "settled",
  });
  const reversal = {
    receiptId: receipt.id,
    source: "manual",
    externalId: crypto.randomUUID(),
    amountMinor: 2000,
    feeReturnedMinor: 25,
    taxReversedMinor: 0,
    discountReversedMinor: 0,
    occurredAt: "2026-12-20T12:00:00.000Z",
  };
  const reversed = await post("tancrmRecordReversal", reversal);
  assert.equal((await post("tancrmRecordReversal", reversal)).id, reversed.id);
  const { balance } = await post("tancrmGetInvoiceLedger", { id: invoice.id });
  assert.equal(balance.outstandingMinor, 6000);
  assert.equal(balance.netMinor, 3925);
  const statement = await post("tancrmGetContactStatement", { contactId });
  assert.equal(
    statement.items.find((item) => item.invoiceId === invoice.id).balance.netMinor,
    3925,
  );
  const pending = await post("tancrmRecordReceipt", {
    invoiceId: invoice.id,
    source: "manual",
    externalId: crypto.randomUUID(),
    currency: "USD",
    amountMinor: 500,
    feeMinor: 0,
    taxMinor: 0,
    discountMinor: 0,
    occurredAt: "2026-12-20T12:00:00.000Z",
    status: "pending",
  });
  assert.equal((await post("tancrmGetInvoiceLedger", { id: invoice.id })).balance.netMinor, 3925);
  await post("tancrmChangeReceiptStatus", {
    id: pending.id,
    revision: pending.revision,
    status: "failed",
  });
  const report = await post("tancrmGetContactValueReport", {});
  assert.equal(
    report.items.find((row) => row.contactId === contactId && row.currency === "USD").netMinor,
    3925,
  );
  for (const [ownerType, ownerId] of [
    ["quote", issued.id],
    ["invoice", invoice.id],
    ["transaction", receipt.id],
  ]) {
    await post("tancrmUpdateCustomFieldSettings", {
      objectType: ownerType,
      revision: 0,
      fields: [
        {
          key: "private_ref",
          label: "Private reference",
          type: "text",
          visibility: "visible",
          state: "active",
          position: 0,
        },
      ],
    });
    const before = await post("tancrmGetCustomFieldValues", { ownerType, ownerId });
    const saved = await post("tancrmUpdateCustomFieldValues", {
      ownerType,
      ownerId,
      ownerRevision: before.ownerRevision,
      fields: [{ key: "private_ref", revision: 0, value: "packed-private-marker" }],
    });
    assert.equal(saved.fields[0].value, "packed-private-marker");
    assert.equal(saved.ownerRevision, before.ownerRevision);
  }
  const portalInvoice = await server.handleClientPortalRequest(
    request({ action: "invoice", id: invoice.id }),
    {
      verifyIdentity: () => proof,
    },
  );
  assert.equal(portalInvoice.status, 200);
  assert.ok(!(await portalInvoice.text()).includes("packed-private-marker"));
  const transactions = await portal({ action: "transactions", id: invoice.id });
  assert.equal(transactions.status, 200);
  const history = await transactions.json();
  assert.equal(history.items.length, 2);
  assert.equal(history.reversals[0].id, reversed.id);
  const other = await post("tancrmCreateContact", {
    name: "Other client",
    email: "other-financial@consumer.example.test",
  });
  const otherInvoice = await post("tancrmIssueInvoice", {
    ...input,
    key: crypto.randomUUID(),
    contactId: other.id,
  });
  const ownInvoices = await (await portal({ action: "invoices", limit: 1 })).json();
  assert.deepEqual(
    ownInvoices.items.map((item) => item.id),
    [invoice.id],
  );
  for (const action of ["invoice", "transactions"]) {
    assert.equal((await portal({ action, id: otherInvoice.id })).status, 403);
  }
  const ownProposals = await (await portal({ action: "proposals" })).json();
  assert.ok(ownProposals.items.some((item) => item.id === issued.id));
  assert.equal(
    (await portal({ action: "proposal", id: issued.id }, { ...proof, principalId: "unbound" }))
      .status,
    403,
  );
  const otherGrant = await post("tancrmCreatePortalGrant", {
    contactId: other.id,
    principalRef: "client-2",
  });
  const otherProof = {
    siteId: "consumer-site",
    principalId: "packed-client-2",
    grantId: otherGrant.id,
  };
  assert.equal((await portal({ action: "invoice", id: invoice.id }, otherProof)).status, 403);
  assert.equal((await portal({ action: "invoice", id: otherInvoice.id }, otherProof)).status, 200);
  await post("tancrmRevokePortalGrant", { id: grant.id });
  const revoked = await server.handleClientPortalRequest(
    request({ action: "invoice", id: invoice.id }),
    {
      verifyIdentity: () => proof,
    },
  );
  assert.equal(revoked.status, 403);
  const policy = await post("tancrmGetPortalPolicy", {});
  const restricted = await post("tancrmUpdatePortalPolicy", {
    revision: policy.revision,
    allowedStatuses: [],
  });
  assert.equal((await portal({ action: "profile" }, otherProof)).status, 403);
  await post("tancrmUpdatePortalPolicy", { revision: restricted.revision, allowedStatuses: null });
  assert.equal((await portal({ action: "profile" }, otherProof)).status, 403);
}

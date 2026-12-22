import assert from "node:assert/strict";

// Run against installed tarballs in the isolated consumer, with synthetic data only.
export async function verifyPackedWorkflows({ post, server }) {
  const contact = await post("tancrmCreateContact", {
    name: "Packed financial client",
    email: "financial@consumer.example.test",
  });
  const contactId = contact.id;
  const draft = await post("tancrmSaveProposalDraft", {
    key: crypto.randomUUID(),
    contactId,
    title: "Scope",
    content: "Work",
    pricing: {
      currency: "USD",
      lines: [{ label: "Work", kind: "item", quantity: "1", unitMinor: 10000, taxBps: 0 }],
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
  assert.equal((await accepted.json()).state, "accepted");
  const profile = await server.handleClientPortalRequest(request({ action: "profile" }), {
    verifyIdentity: () => proof,
  });
  assert.equal(profile.status, 200);

  const input = {
    key: crypto.randomUUID(),
    contactId,
    pricing: {
      currency: "USD",
      lines: [{ label: "Work", kind: "item", quantity: "1", unitMinor: 10000, taxBps: 0 }],
    },
  };
  const invoice = await post("tancrmIssueInvoice", input);
  assert.equal((await post("tancrmIssueInvoice", input)).id, invoice.id);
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
  await post("tancrmRevokePortalGrant", { id: grant.id });
  const revoked = await server.handleClientPortalRequest(
    request({ action: "invoice", id: invoice.id }),
    {
      verifyIdentity: () => proof,
    },
  );
  assert.equal(revoked.status, 403);
}

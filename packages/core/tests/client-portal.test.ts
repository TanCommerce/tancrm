import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { createPortalGrant, revokePortalGrant } from "../src/incoming.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { handleClientPortalRequest } from "../src/client-portal.ts";
import { getPortalPolicy, updatePortalPolicy } from "../src/portal-policy.ts";
import { saveProposalDraft } from "../src/proposal-drafts.ts";
import { issueInvoice } from "../src/invoices.ts";
import { recordReceipt } from "../src/receipt-ledger.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
async function setup() {
  const contact = await saveContact(
    { name: "Portal client", email: crypto.randomUUID() + "@example.test", status: "lead" },
    "staff",
    undefined,
    "site-a",
  );
  const grant = await createPortalGrant("site-a", contact.id, "principal-" + contact.id, "staff");
  return {
    contact,
    grant,
    proof: { siteId: "site-a", principalId: grant.principalId, grantId: grant.id },
  };
}
type Proof = { siteId: string; principalId: string; grantId: string };
async function call(proof: Proof | undefined, body: unknown, origin = "https://example.test") {
  return handleClientPortalRequest(
    new Request("https://example.test/portal", {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(body),
    }),
    { verifyIdentity: async () => proof },
  );
}
it("requires a current verified grant and permits only safe profile fields", async () => {
  const { contact, grant, proof } = await setup();
  expect((await call(undefined, { action: "profile" })).status).toBe(403);
  expect((await call({ ...proof, principalId: "foreign" }, { action: "profile" })).status).toBe(
    403,
  );
  expect((await call(proof, { action: "profile" }, "https://evil.test")).status).toBe(403);
  const profile = await call(proof, { action: "profile" });
  expect(await profile.json()).toMatchObject({
    id: contact.id,
    name: contact.name,
    revision: contact.revision,
  });
  expect(
    (
      await call(proof, {
        action: "update-profile",
        revision: contact.revision,
        fields: { email: "other@example.test" },
      })
    ).status,
  ).toBe(400);
  expect(
    (
      await call(proof, {
        action: "update-profile",
        revision: contact.revision,
        fields: { name: "New name" },
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call(proof, {
        action: "update-profile",
        revision: contact.revision,
        fields: { name: "Stale" },
      })
    ).status,
  ).toBe(409);
  await revokePortalGrant("site-a", grant.id, "staff");
  expect((await call(proof, { action: "profile" })).status).toBe(403);
});
it("excludes drafts and foreign financial documents", async () => {
  const a = await setup(),
    b = await setup();
  const pricing = {
    currency: "USD",
    lines: [{ label: "Work", kind: "item", quantity: "1", unitMinor: 1000, taxBps: 0 }],
  };
  const draft = await saveProposalDraft("site-a", "staff", {
    key: crypto.randomUUID(),
    contactId: a.contact.id,
    title: "Private",
    content: "Scope",
    pricing,
  });
  const invoice = await issueInvoice("site-a", "staff", {
    key: crypto.randomUUID(),
    contactId: b.contact.id,
    pricing,
  });
  await recordReceipt("site-a", "staff", {
    invoiceId: invoice.id,
    source: "manual",
    externalId: crypto.randomUUID(),
    currency: "USD",
    amountMinor: 1000,
    feeMinor: 0,
    taxMinor: 0,
    discountMinor: 0,
    occurredAt: "2026-12-20T00:00:00.000Z",
    status: "settled",
  });
  expect((await call(a.proof, { action: "proposal", id: draft.id })).status).toBe(403);
  expect((await call(a.proof, { action: "invoice", id: invoice.id })).status).toBe(403);
  expect((await call(a.proof, { action: "transactions", id: invoice.id })).status).toBe(403);
  expect(
    await (await call(b.proof, { action: "transactions", id: invoice.id })).json(),
  ).toMatchObject({ items: [{ amountMinor: 1000 }] });
});
it("revokes grants on policy, status and feature changes without resurrection", async () => {
  const a = await setup();
  const policy = await getPortalPolicy("site-a");
  await updatePortalPolicy("site-a", "staff", {
    revision: policy.revision,
    allowedStatuses: ["customer"],
  });
  expect((await call(a.proof, { action: "profile" })).status).toBe(403);
  await updatePortalPolicy("site-a", "staff", {
    revision: policy.revision + 1,
    allowedStatuses: null,
  });
  expect((await call(a.proof, { action: "profile" })).status).toBe(403);
  const b = await setup();
  await updatePortalPolicy("site-a", "staff", {
    revision: policy.revision + 2,
    allowedStatuses: ["lead"],
  });
  await saveContact(
    { name: b.contact.name, email: b.contact.email, status: "customer" },
    "staff",
    { id: b.contact.id, revision: b.contact.revision },
    "site-a",
  );
  expect((await call(b.proof, { action: "profile" })).status).toBe(403);
  await updatePortalPolicy("site-a", "staff", {
    revision: policy.revision + 3,
    allowedStatuses: null,
  });
  const c = await setup();
  const disabled = await updateFeatureControls("site-a", "staff", {
    key: "portal",
    enabled: false,
    revision: 0,
  });
  expect((await call(c.proof, { action: "profile" })).status).toBe(403);
  await updateFeatureControls("site-a", "staff", {
    key: "portal",
    enabled: true,
    revision: disabled.revision,
  });
  expect((await call(c.proof, { action: "profile" })).status).toBe(403);
});

it("lists and accepts only the bound client's issued proposals and invoices", async () => {
  const a = await setup(),
    b = await setup();
  const pricing = {
    currency: "USD",
    lines: [{ label: "Work", kind: "item", quantity: "1", unitMinor: 1000, taxBps: 0 }],
  };
  const draft = await saveProposalDraft("site-a", "staff", {
    key: crypto.randomUUID(),
    contactId: a.contact.id,
    title: "Scope",
    content: "Work",
    pricing,
  });
  const { issueProposal } = await import("../src/proposal-issuance.ts");
  const issued = await issueProposal("site-a", "staff", "mail", {
    id: draft.id,
    revision: draft.revision,
  });
  const invoice = await issueInvoice("site-a", "staff", {
    key: crypto.randomUUID(),
    contactId: a.contact.id,
    pricing,
  });
  const quotes = await (await call(a.proof, { action: "proposals" })).json();
  expect(quotes.items).toHaveLength(1);
  expect(quotes.items[0].id).toBe(issued.id);
  expect(
    (await call(b.proof, { action: "accept-proposal", id: issued.id, revision: issued.revision }))
      .status,
  ).toBe(403);
  expect(
    (await call(a.proof, { action: "accept-proposal", id: issued.id, revision: issued.revision }))
      .status,
  ).toBe(200);
  expect(
    (await call(a.proof, { action: "accept-proposal", id: issued.id, revision: issued.revision }))
      .status,
  ).toBe(409);
  expect(await (await call(a.proof, { action: "invoice", id: invoice.id })).json()).toMatchObject({
    id: invoice.id,
  });
  expect((await call(b.proof, { action: "invoices" })).status).toBe(200);
});

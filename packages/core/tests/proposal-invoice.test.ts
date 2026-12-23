import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { deleteContact } from "../src/contact-deletion.ts";
import { getFeatureControls, updateFeatureControls } from "../src/feature-controls.ts";
import { createPortalGrant } from "../src/incoming.ts";
import { listInvoices } from "../src/invoices.ts";
import { saveProposalDraft } from "../src/proposal-drafts.ts";
import {
  handleProposalAcceptance,
  issueProposal,
  issueProposalInvoice,
} from "../src/proposal-issuance.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const pricing = {
  currency: "USD",
  lines: [{ label: "Work", kind: "item", quantity: "2", unitMinor: 4500, taxBps: 0 }],
  shipping: { minor: 1000, taxBps: 0 },
};
async function setup(accepted = true) {
  const contact = await saveContact(
    { name: "Proposal client", email: crypto.randomUUID() + "@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const draft = await saveProposalDraft("site-a", "staff", {
    key: crypto.randomUUID(),
    contactId: contact.id,
    title: "Scope",
    content: "Work",
    pricing,
  });
  if (!accepted) {
    return { contact, proposal: draft };
  }
  const issued = await issueProposal("site-a", "staff", "mail", {
    id: draft.id,
    revision: draft.revision,
  });
  const grant = await createPortalGrant("site-a", contact.id, "principal-" + contact.id, "staff");
  const response = await handleProposalAcceptance(
    new Request("https://example.test/accept", {
      method: "POST",
      headers: { origin: "https://example.test", "content-type": "application/json" },
      body: JSON.stringify({ id: issued.id, revision: issued.revision }),
    }),
    {
      verifyIdentity: () => ({
        siteId: "site-a",
        principalId: grant.principalId,
        grantId: grant.id,
      }),
    },
  );
  expect(response.status).toBe(200);
  return { contact, proposal: (await response.json()) as typeof issued };
}
it("issues one linked invoice from the accepted server snapshot across staff retries", async () => {
  const { contact, proposal } = await setup();
  const input = { id: proposal.id, revision: proposal.revision };
  const [first, retry] = await Promise.all([
    issueProposalInvoice("site-a", "staff-a", input),
    issueProposalInvoice("site-a", "staff-b", input),
  ]);
  expect(retry).toEqual(first);
  expect(first).toMatchObject({
    contactId: contact.id,
    proposalId: proposal.id,
    proposalRevision: proposal.revision,
    total: { currency: "USD", totalMinor: 10_000 },
  });
  expect((await listInvoices("site-a", contact.id)).items).toEqual([first]);
  expect(await issueProposalInvoice("site-a", "staff-a", input)).toEqual(first);
});
it("rejects drafts, stale revisions, foreign sites and untrusted totals", async () => {
  const draft = await setup(false);
  const { contact, proposal } = await setup();
  await expect(
    issueProposalInvoice("site-a", "staff", {
      id: draft.proposal.id,
      revision: draft.proposal.revision,
    }),
  ).rejects.toThrow();
  await expect(
    issueProposalInvoice("site-a", "staff", { id: proposal.id, revision: proposal.revision - 1 }),
  ).rejects.toThrow();
  await expect(
    issueProposalInvoice("site-b", "staff", { id: proposal.id, revision: proposal.revision }),
  ).rejects.toThrow();
  expect(
    (
      await fixture.call("tancrmIssueProposalInvoice", {
        id: proposal.id,
        revision: proposal.revision,
        totalMinor: 1,
      })
    ).status,
  ).toBe(400);
  for (const grant of ["read", "write"] as const) {
    fixture.grants.delete(grant);
    try {
      expect(
        (
          await fixture.call("tancrmIssueProposalInvoice", {
            id: proposal.id,
            revision: proposal.revision,
          })
        ).status,
      ).toBe(403);
    } finally {
      fixture.grants.add(grant);
    }
  }
  expect((await listInvoices("site-a", contact.id)).items).toEqual([]);
});

it("blocks disabled features and deleted contacts without allocating an invoice", async () => {
  const { contact, proposal } = await setup();
  const input = { id: proposal.id, revision: proposal.revision };
  const controls = await getFeatureControls("site-a");
  const off = await updateFeatureControls("site-a", "staff", {
    key: "invbuilder",
    enabled: false,
    revision: controls.revision,
  });
  try {
    await expect(issueProposalInvoice("site-a", "staff", input)).rejects.toThrow();
  } finally {
    await updateFeatureControls("site-a", "staff", {
      key: "invbuilder",
      enabled: true,
      revision: off.revision,
    });
  }
  expect((await listInvoices("site-a", contact.id)).items).toEqual([]);
  await deleteContact("site-a", "staff", { id: contact.id, revision: contact.revision });
  await expect(issueProposalInvoice("site-a", "staff", input)).rejects.toThrow();
});

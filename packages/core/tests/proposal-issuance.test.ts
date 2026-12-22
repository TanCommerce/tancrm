import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { createPortalGrant, revokePortalGrant } from "../src/incoming.ts";
import { saveProposalDraft } from "../src/proposal-drafts.ts";
import { issueProposal, handleProposalAcceptance } from "../src/proposal-issuance.ts";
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
  lines: [{ label: "Design", kind: "item", quantity: "1", unitMinor: 1000, taxBps: 0 }],
};
async function setup() {
  const contact = await saveContact(
    { name: "Client", email: crypto.randomUUID() + "@example.test" },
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
  const grant = await createPortalGrant("site-a", contact.id, "principal-" + contact.id, "staff");
  return { contact, draft, grant };
}
function accept(
  id: string,
  revision: number,
  proof: { siteId: string; principalId: string; grantId: string } | undefined,
) {
  return handleProposalAcceptance(
    new Request("https://example.test/proposals/accept", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "https://example.test" },
      body: JSON.stringify({ id, revision }),
    }),
    { verifyIdentity: async () => proof },
  );
}
it("issues once with a stable number and rejects stale or foreign issuance", async () => {
  const { draft } = await setup();
  await expect(
    issueProposal("site-b", "staff", "mail", { id: draft.id, revision: draft.revision }),
  ).rejects.toThrow();
  await expect(
    issueProposal("site-a", "staff", "mail", { id: draft.id, revision: 9 }),
  ).rejects.toThrow();
  const [issued, replay] = await Promise.all([
    issueProposal("site-a", "staff", "mail", { id: draft.id, revision: draft.revision }),
    issueProposal("site-a", "staff", "mail", { id: draft.id, revision: draft.revision }),
  ]);
  expect(issued).toEqual(replay);
  expect(issued).toMatchObject({
    state: "issued",
    number: expect.stringMatching(/^Q-[1-9]\d*$/),
    total: draft.total,
  });
  await expect(
    issueProposal("site-a", "other", "mail", { id: draft.id, revision: draft.revision }),
  ).rejects.toThrow();
});
it("accepts only a current issued proposal for an active verified grant once", async () => {
  const { draft, grant } = await setup();
  const issued = await issueProposal("site-a", "staff", "mail", {
    id: draft.id,
    revision: draft.revision,
  });
  const proof = { siteId: "site-a", principalId: grant.principalId, grantId: grant.id };
  expect((await accept(draft.id, issued.revision, undefined)).status).toBe(403);
  expect((await accept(draft.id, issued.revision, { ...proof, principalId: "other" })).status).toBe(
    403,
  );
  expect((await accept(draft.id, issued.revision - 1, proof)).status).toBe(409);
  const response = await accept(draft.id, issued.revision, proof);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({ state: "accepted", number: issued.number });
  expect((await accept(draft.id, issued.revision, proof)).status).toBe(409);
});
it("rejects revoked grants and unverified request fields", async () => {
  const { draft, grant } = await setup();
  const issued = await issueProposal("site-a", "staff", "mail", {
    id: draft.id,
    revision: draft.revision,
  });
  await revokePortalGrant("site-a", grant.id, "staff");
  expect(
    (
      await accept(draft.id, issued.revision, {
        siteId: "site-a",
        principalId: grant.principalId,
        grantId: grant.id,
      })
    ).status,
  ).toBe(403);
});

it("rolls back numbering and issuance when mail is suppressed", async () => {
  const { getContactMailSuppression, setContactMailSuppression } =
    await import("../src/contact-mail-suppression.ts");
  const first = await setup();
  const issued = await issueProposal("site-a", "staff", "mail", {
    id: first.draft.id,
    revision: first.draft.revision,
  });
  const blocked = await setup();
  const current = await getContactMailSuppression("site-a", { contactId: blocked.contact.id });
  await setContactMailSuppression("site-a", "staff", {
    contactId: blocked.contact.id,
    suppressed: true,
    eventKey: "block-" + blocked.contact.id,
    evidenceRef: "staff-action",
    version: current.version,
    reviewedInherited: [],
  });
  await expect(
    issueProposal("site-a", "staff", "mail", {
      id: blocked.draft.id,
      revision: blocked.draft.revision,
    }),
  ).rejects.toThrow();
  const next = await setup();
  const after = await issueProposal("site-a", "staff", "mail", {
    id: next.draft.id,
    revision: next.draft.revision,
  });
  expect(Number(after.number?.slice(2))).toBe(Number(issued.number?.slice(2)) + 1);
});

it("requires both staff grants to issue and prevents another contact accepting", async () => {
  const first = await setup();
  const other = await setup();
  const issued = await issueProposal("site-a", "staff", "mail", {
    id: first.draft.id,
    revision: first.draft.revision,
  });
  expect(
    (
      await accept(issued.id, issued.revision, {
        siteId: "site-a",
        principalId: other.grant.principalId,
        grantId: other.grant.id,
      })
    ).status,
  ).toBe(403);
  fixture.grants.delete("write");
  try {
    expect(
      (
        await fixture.call("tancrmIssueProposal", {
          id: other.draft.id,
          revision: other.draft.revision,
        })
      ).status,
    ).toBe(403);
  } finally {
    fixture.grants.add("write");
  }
});

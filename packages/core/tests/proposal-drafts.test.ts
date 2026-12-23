import { tancrmDefinition } from "../src/definition.ts";
import { deleteContact } from "../src/contact-deletion.ts";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { initializeProposalTemplate, saveProposalTemplate } from "../src/proposal-templates.ts";
import { getProposalDraft, listProposalDrafts, saveProposalDraft } from "../src/proposal-drafts.ts";
import { exportPublicCmsContent } from "../src/public-transfer.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("registers proposals as private system records", () => {
  const collection = tancrmDefinition.collections?.find((item) => item.name === "tancrm_proposal");
  expect(collection).toMatchObject({
    system: true,
    access: { read: [], write: [], create: [], update: [], publish: [], delete: [] },
  });
});

const pricing = {
  currency: "USD",
  lines: [{ label: "Design", kind: "item", quantity: "1.5", unitMinor: 10_000, taxBps: 1000 }],
};

it("copies a selected template revision and calculates private draft totals", async () => {
  const contact = await saveContact(
    { name: "Proposal client", email: "proposal-client@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const template = await initializeProposalTemplate("site-a", "staff");
  const input = {
    key: crypto.randomUUID(),
    contactId: contact.id,
    template: { id: template.id, revision: template.revision },
    pricing,
  };
  const [draft, replay] = await Promise.all([
    saveProposalDraft("site-a", "staff", input),
    saveProposalDraft("site-a", "staff", input),
  ]);
  expect(replay).toEqual(draft);
  expect(draft).toMatchObject({
    state: "draft",
    title: template.template.title,
    content: template.template.content,
    total: { totalMinor: 16_500 },
  });
  expect(await saveProposalDraft("site-a", "staff", input)).toEqual(draft);
  await saveProposalTemplate("site-a", "staff", {
    id: template.id,
    revision: template.revision,
    template: { ...template.template, title: "Changed template" },
  });
  expect(await getProposalDraft("site-a", draft.id)).toEqual(draft);
  await expect(getProposalDraft("site-b", draft.id)).rejects.toThrow();
  await expect(exportPublicCmsContent(["tancrm_proposal"])).rejects.toThrow();
});

it("rejects cross-site contacts, client totals, conflicts and stale edits", async () => {
  const contact = await saveContact(
    { name: "Draft client", email: "draft-client@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const input = {
    key: crypto.randomUUID(),
    contactId: contact.id,
    title: "Proposal",
    content: "Scope",
    pricing,
  };
  await expect(saveProposalDraft("site-b", "staff", input)).rejects.toThrow();
  await expect(saveProposalDraft("site-a", "staff", { ...input, totalMinor: 1 })).rejects.toThrow();
  const draft = await saveProposalDraft("site-a", "staff", input);
  await expect(
    saveProposalDraft("site-a", "staff", { ...input, title: "Different" }),
  ).rejects.toThrow();
  const edited = await saveProposalDraft("site-a", "staff", {
    id: draft.id,
    revision: draft.revision,
    title: "Revised",
    content: "New scope",
    pricing,
  });
  expect(edited.revision).toBe(draft.revision + 1);
  await expect(
    saveProposalDraft("site-a", "other", {
      id: draft.id,
      revision: draft.revision,
      title: "Stale",
      content: "Stale",
      pricing,
    }),
  ).rejects.toThrow();
});

it("keeps deleted contact proposals isolated from a reused email", async () => {
  const contact = await saveContact(
    { name: "Old proposal contact", email: "reused-proposal@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const draft = await saveProposalDraft("site-a", "staff", {
    key: crypto.randomUUID(),
    contactId: contact.id,
    title: "Private",
    content: "Private scope",
    pricing,
  });
  await deleteContact("site-a", "staff", { id: contact.id, revision: contact.revision });
  const replacement = await saveContact(
    { name: "New proposal contact", email: contact.email },
    "staff",
    undefined,
    "site-a",
  );
  await expect(getProposalDraft("site-a", draft.id)).rejects.toThrow();
  expect((await listProposalDrafts("site-a", replacement.id)).items).toEqual([]);
});

it("rejects stale or archived template references and denied writes", async () => {
  const contact = await saveContact(
    { name: "Template client", email: "template-client@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const template = await initializeProposalTemplate("site-a", "staff");
  const archived = await saveProposalTemplate("site-a", "staff", {
    id: template.id,
    revision: template.revision,
    template: { ...template.template, state: "archived" },
  });
  for (const revision of [template.revision, archived.revision]) {
    await expect(
      saveProposalDraft("site-a", "staff", {
        key: crypto.randomUUID(),
        contactId: contact.id,
        template: { id: template.id, revision },
        pricing,
      }),
    ).rejects.toThrow();
  }
  fixture.grants.delete("write");
  try {
    expect(
      (
        await fixture.call("tancrmSaveProposalDraft", {
          key: crypto.randomUUID(),
          contactId: contact.id,
          title: "Denied",
          content: "Scope",
          pricing,
        })
      ).status,
    ).toBe(403);
    expect((await fixture.call("tancrmListProposalDrafts", { contactId: contact.id })).status).toBe(
      200,
    );
  } finally {
    fixture.grants.add("write");
  }
});

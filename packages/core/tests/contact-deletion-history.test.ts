import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { getStorage, onCmsEvent, listCollectionsMeta } from "@tanstack/cms-core/server";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { companyAssociationCollection } from "../src/company-model.ts";
import { setupIncomingFixture, item } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("revokes linked access atomically and isolates history when the address is reused", async () => {
  const contact = await saveContact(
    { name: "Delete fixture", email: "delete-history@example.test", status: "lead" },
    "fixture-owner",
    undefined,
    "site-a",
  );
  const linkId = await fixture.seedLinkForSource("delete-subject", contact.id);
  const companyResponse = await fixture.call("tancrmCreateCompany", { name: "Linked company" });
  expect(companyResponse.status).toBe(200);
  const company = (await companyResponse.json()).result as { id: string };
  expect(
    (await fixture.call("tancrmAssociateCompany", { contactId: contact.id, companyId: company.id }))
      .status,
  ).toBe(200);
  expect(
    (
      await fixture.call("tancrmCreatePortalGrant", {
        contactId: contact.id,
        principalRef: "host-principal-delete",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await fixture.call("tancrmRecordMarketingConsent", {
        contactId: contact.id,
        eventKey: "delete-consent",
        purpose: "updates",
        channel: "email",
        decision: "granted",
        occurredAt: "2026-12-21T17:00:00.000Z",
        evidenceRef: "evidence:delete",
      })
    ).status,
  ).toBe(200);
  const adapter = fixture.createAdapter();
  const payload = item("delete-before", {
    subject: "delete-subject",
    email: "delete-history@example.test",
  });
  expect(await adapter.receive(fixture.request(payload))).toMatchObject({
    disposition: "linked",
    replayed: false,
  });
  const before = await fixture.counts();
  const removed = await fixture.call("tancrmDeleteContact", {
    id: contact.id,
    revision: contact.revision,
  });
  expect(removed.status).toBe(200);
  expect(
    (await fixture.call("tancrmDeleteContact", { id: contact.id, revision: contact.revision }))
      .status,
  ).toBe(404);
  const after = await fixture.counts();
  expect(after.activities).toEqual(before.activities);
  expect(after.consents).toEqual(before.consents);
  expect(after.links.find((r) => r.id === linkId)?.doc).toMatchObject({
    state: "revoked",
    revokedBy: "incoming-reviewer",
  });
  expect(after.portalGrants.find((r) => r.doc.contactId === contact.id)?.doc).toMatchObject({
    state: "revoked",
    revokedBy: "incoming-reviewer",
  });
  const associations = await (
    await getStorage()
  ).queryDocuments({
    collections: [companyAssociationCollection.name],
    where: [{ field: "contactId", value: contact.id, scalar: true }],
  });
  expect(associations.items[0]?.doc).toMatchObject({
    state: "removed",
    removedBy: "incoming-reviewer",
  });
  const replacement = await saveContact(
    { name: "Replacement", email: "delete-history@example.test", status: "lead" },
    "fixture-owner",
    undefined,
    "site-a",
  );
  expect(replacement.id).not.toBe(contact.id);
  expect(await adapter.receive(fixture.request(payload))).toMatchObject({
    disposition: "linked",
    replayed: true,
  });
  expect(
    await adapter.receive(
      fixture.request(
        item("delete-after", { subject: "delete-subject", email: "delete-history@example.test" }),
      ),
    ),
  ).toMatchObject({ disposition: "pending", reason: "revoked" });
  const final = await fixture.counts();
  expect(final.activities).toEqual(before.activities);
  expect(final.consents).toEqual(before.consents);
  expect(final.portalGrants.some((r) => r.doc.contactId === replacement.id)).toBe(false);
});

it("serializes deletion against a concurrent edit", async () => {
  const contact = await saveContact(
    { name: "Race", email: "delete-race@example.test", status: "lead" },
    "fixture-owner",
    undefined,
    "site-a",
  );
  const [deletion, edit] = await Promise.all([
    fixture.call("tancrmDeleteContact", { id: contact.id, revision: contact.revision }),
    fixture.call("tancrmUpdateContact", {
      id: contact.id,
      revision: contact.revision,
      name: "Edited",
      email: "delete-race@example.test",
      status: "lead",
    }),
  ]);
  expect([deletion.status, edit.status].filter((s) => s === 200)).toHaveLength(1);
  expect([deletion.status, edit.status].some((s) => s === 404 || s === 409)).toBe(true);
});

it("rolls back linked revocations when a stored grant is invalid", async () => {
  const contact = await saveContact(
    { name: "Rollback", email: "delete-rollback@example.test", status: "lead" },
    "fixture-owner",
    undefined,
    "site-a",
  );
  const linkId = await fixture.seedLinkForSource("rollback-subject", contact.id);
  const storage = await getStorage();
  const id = crypto.randomUUID();
  await storage.transaction(async (tx) => {
    await tx.putDocument(
      {
        collection: "tancrm_portal_grant",
        id,
        updatedAt: new Date().toISOString(),
        doc: { siteId: "site-a", contactId: contact.id, state: "active" },
      },
      {
        published: false,
        locale: "en",
        slug: null,
        title: id,
        publishAt: null,
        unpublishAt: null,
        deletedAt: null,
      },
    );
  });
  const response = await fixture.call("tancrmDeleteContact", {
    id: contact.id,
    revision: contact.revision,
  });
  expect(response.status).not.toBe(200);
  expect((await storage.getDocument("tancrm_identity_link", linkId))?.doc.state).toBe("active");
  expect((await storage.getDocument("tancrm_contact", contact.id))?.deletedAt).toBeNull();
});

it("keeps deletion and tombstone data private across generic CMS surfaces", async () => {
  const email = "private-delete-boundary@example.test";
  const contact = await saveContact(
    { name: "Private deletion boundary", email, status: "lead" },
    "fixture-owner",
    undefined,
    "site-a",
  );
  const storage = await getStorage();
  const revisions = await storage.listRevisions("tancrm_contact", contact.id);
  const events: Array<unknown> = [];
  const unsubscribe = onCmsEvent((event) => events.push(event));
  try {
    expect(
      (await fixture.call("tancrmDeleteContact", { id: contact.id, revision: contact.revision }))
        .status,
    ).toBe(200);
    expect((await storage.getDocument("tancrm_contact", contact.id))?.doc).toMatchObject({
      siteId: "site-a",
      deletedBy: "incoming-reviewer",
    });
    expect(
      JSON.stringify((await storage.getDocument("tancrm_contact", contact.id))?.doc),
    ).not.toContain(email);
    expect(listCollectionsMeta().map((entry) => entry.name)).not.toContain("tancrm_contact");
    expect(await storage.listRevisions("tancrm_contact", contact.id)).toEqual(revisions);
    const url = new URL("https://host.example.test/api/cms/v1/ops/list_revisions");
    url.searchParams.set("input", JSON.stringify({ collection: "tancrm_contact", id: contact.id }));
    const response = await createCmsApiHandler()(
      new Request(url, {
        headers: { origin: url.origin, "x-cms-read-mode": "edit" },
      }),
    );
    expect(await response.text()).not.toContain(email);
    expect(JSON.stringify(events)).not.toContain(email);
    expect(JSON.stringify(await storage.listAudit())).not.toContain(email);
    expect(
      JSON.stringify(await storage.claimEvents?.(new Date(Date.now() + 60_000).toISOString(), 100)),
    ).not.toContain(email);
  } finally {
    unsubscribe();
  }
});

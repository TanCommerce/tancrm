import { getStorage } from "@tanstack/cms-core/server";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { setupIncomingFixture, item } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
async function call(name: string, input: object) {
  const response = await fixture.call("tancrm" + name, input);
  return {
    status: response.status,
    body: (await response.json()) as {
      result: {
        primaryId: string;
        secondaryId: string;
        primaryRevision: number;
        secondaryRevision: number;
        revision: number;
        mergedAt: string;
        replayed: boolean;
        previewHash: string;
        fields: Array<{ field: string; action: string }>;
      };
    },
  };
}
it("previews, consolidates relationships and preserves source security history on replay", async () => {
  const primary = await saveContact(
    { name: "Primary", email: "primary-merge@example.test", status: "lead", city: "" },
    "fixture",
    undefined,
    "site-a",
  );
  const secondary = await saveContact(
    { name: "Secondary", email: "secondary-merge@example.test", status: "customer", city: "Lagos" },
    "fixture",
    undefined,
    "site-a",
  );
  const link = await fixture.seedLinkForSource("merge-subject", secondary.id);
  const company = (
    await (await fixture.call("tancrmCreateCompany", { name: "Merge company" })).json()
  ).result as { id: string };
  await fixture.call("tancrmAssociateCompany", { contactId: secondary.id, companyId: company.id });
  await fixture.call("tancrmCreatePortalGrant", {
    contactId: secondary.id,
    principalRef: "host-principal-merge",
  });
  await fixture.call("tancrmRecordMarketingConsent", {
    contactId: secondary.id,
    eventKey: "merge-consent",
    purpose: "updates",
    channel: "email",
    decision: "granted",
    occurredAt: "2026-12-21T17:00:00.000Z",
    evidenceRef: "evidence:merge",
  });
  const adapter = fixture.createAdapter();
  await adapter.receive(
    fixture.request(
      item("merge-before", { subject: "merge-subject", email: "secondary-merge@example.test" }),
    ),
  );
  const before = await fixture.counts();
  const preview = await call("PreviewContactMerge", {
    primaryId: primary.id,
    secondaryId: secondary.id,
  });
  expect(preview.status).toBe(200);
  expect(preview.body.result.fields).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ field: "city", action: "fill" }),
      expect.objectContaining({ field: "name", action: "retain" }),
    ]),
  );
  const input = {
    primaryId: primary.id,
    secondaryId: secondary.id,
    primaryRevision: primary.revision,
    secondaryRevision: secondary.revision,
    previewHash: preview.body.result.previewHash,
  };
  const merged = await call("ConfirmContactMerge", input);
  expect(merged.status).toBe(200);
  const replay = await call("ConfirmContactMerge", input);
  expect(replay.body.result.replayed).toBe(true);
  const receipt = await call("GetContactMergeReceipt", { secondaryId: secondary.id });
  expect(receipt.status).toBe(200);
  expect(receipt.body.result).toEqual({
    primaryId: primary.id,
    secondaryId: secondary.id,
    revision: replay.body.result.revision,
    mergedAt: replay.body.result.mergedAt,
  });
  const storage = await getStorage();
  expect((await storage.getDocument("tancrm_contact", primary.id))?.doc).toMatchObject({
    name: "Primary",
    email: "primary-merge@example.test",
    city: "Lagos",
    status: "lead",
  });
  expect((await storage.getDocument("tancrm_contact", secondary.id))?.deletedAt).toBeTruthy();
  const after = await fixture.counts();
  expect(after.activities).toEqual(before.activities);
  expect(after.consents).toEqual(before.consents);
  expect(after.links.find((r) => r.id === link)?.doc.state).toBe("revoked");
  expect(after.portalGrants.find((r) => r.doc.contactId === secondary.id)?.doc.state).toBe(
    "revoked",
  );
  expect(after.portalGrants.some((r) => r.doc.contactId === primary.id)).toBe(false);
  const companies = await fixture.call("tancrmContactCompanies", { contactId: primary.id });
  expect((await companies.json()).result.items).toHaveLength(1);
  expect(
    await adapter.receive(
      fixture.request(
        item("merge-after", { subject: "merge-subject", email: "secondary-merge@example.test" }),
      ),
    ),
  ).toMatchObject({ disposition: "pending", reason: "revoked" });
});

it("rejects same, stale and unauthorized merges without changing records", async () => {
  const a = await saveContact(
    { name: "A", email: "merge-a@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const b = await saveContact(
    { name: "B", email: "merge-b@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const preview = await call("PreviewContactMerge", { primaryId: a.id, secondaryId: b.id });
  const input = {
    primaryId: a.id,
    secondaryId: b.id,
    primaryRevision: a.revision,
    secondaryRevision: b.revision,
    previewHash: preview.body.result.previewHash,
  };
  expect((await call("ConfirmContactMerge", { ...input, secondaryId: a.id })).status).not.toBe(200);
  expect(
    (await call("ConfirmContactMerge", { ...input, primaryRevision: a.revision + 1 })).status,
  ).toBe(409);
  fixture.grants.delete("write");
  try {
    expect((await call("PreviewContactMerge", { primaryId: a.id, secondaryId: b.id })).status).toBe(
      403,
    );
  } finally {
    fixture.grants.add("write");
  }
  const storage = await getStorage();
  expect((await storage.getDocument("tancrm_contact", a.id))?.doc._revision).toBe(a.revision);
  expect((await storage.getDocument("tancrm_contact", b.id))?.deletedAt).toBeNull();
});

it("fills visible custom fields while retaining conflicts and source provenance", async () => {
  const field = {
    label: "Category",
    type: "text",
    visibility: "visible",
    state: "active",
    position: 0,
  };
  expect(
    (
      await fixture.call("tancrmUpdateCustomFieldSettings", {
        objectType: "contact",
        revision: 0,
        fields: [
          { ...field, key: "category" },
          { ...field, key: "note", position: 1 },
          { ...field, key: "hidden", visibility: "hidden", position: 2 },
        ],
      })
    ).status,
  ).toBe(200);
  const primary = await saveContact(
    { name: "Primary custom", email: "pc-merge@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const secondary = await saveContact(
    { name: "Secondary custom", email: "sc-merge@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const set = async (ownerId: string, ownerRevision: number, fields: Array<object>) => {
    const response = await fixture.call("tancrmUpdateCustomFieldValues", {
      ownerType: "contact",
      ownerId,
      ownerRevision,
      fields,
    });
    expect(response.status).toBe(200);
    return (await response.json()).result as { ownerRevision: number };
  };
  const p = await set(primary.id, primary.revision, [{ key: "note", revision: 0, value: "Keep" }]);
  const s = await set(secondary.id, secondary.revision, [
    { key: "category", revision: 0, value: "Fill" },
    { key: "note", revision: 0, value: "Other" },
    { key: "hidden", revision: 0, value: "Private" },
  ]);
  const preview = await call("PreviewContactMerge", {
    primaryId: primary.id,
    secondaryId: secondary.id,
  });
  expect(preview.body.result.fields).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ field: "custom:category", action: "fill" }),
      expect.objectContaining({ field: "custom:note", action: "retain" }),
    ]),
  );
  expect(JSON.stringify(preview.body.result)).not.toContain("Private");
  const merged = await call("ConfirmContactMerge", {
    primaryId: primary.id,
    secondaryId: secondary.id,
    primaryRevision: p.ownerRevision,
    secondaryRevision: s.ownerRevision,
    previewHash: preview.body.result.previewHash,
  });
  expect(merged.status).toBe(200);
  const result = await (
    await fixture.call("tancrmGetCustomFieldValues", { ownerType: "contact", ownerId: primary.id })
  ).json();
  expect(result.result.fields).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ key: "category", value: "Fill" }),
      expect.objectContaining({ key: "note", value: "Keep" }),
    ]),
  );
  expect(result.result.fields.some((f: { key: string }) => f.key === "hidden")).toBe(false);
});

it("requires a fresh preview when relationships change and rolls back invalid revocations", async () => {
  const primary = await saveContact(
    { name: "Primary race", email: "pr-merge@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const secondary = await saveContact(
    { name: "Secondary race", email: "sr-merge@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const pair = { primaryId: primary.id, secondaryId: secondary.id };
  const first = await call("PreviewContactMerge", pair);
  const company = (
    await (await fixture.call("tancrmCreateCompany", { name: "Race company" })).json()
  ).result as { id: string };
  await fixture.call("tancrmAssociateCompany", { contactId: secondary.id, companyId: company.id });
  const input = {
    ...pair,
    primaryRevision: primary.revision,
    secondaryRevision: secondary.revision,
  };
  expect(
    (await call("ConfirmContactMerge", { ...input, previewHash: first.body.result.previewHash }))
      .status,
  ).toBe(409);
  const storage = await getStorage();
  const now = new Date().toISOString();
  const invalidId = crypto.randomUUID();
  await storage.transaction(async (tx) => {
    await tx.putDocument(
      {
        collection: "tancrm_portal_grant",
        id: invalidId,
        updatedAt: now,
        doc: { siteId: "site-a", contactId: secondary.id, state: "active" },
      },
      {
        published: false,
        locale: "en",
        slug: null,
        title: invalidId,
        publishAt: null,
        unpublishAt: null,
        deletedAt: null,
      },
    );
  });
  const preview = await call("PreviewContactMerge", pair);
  expect(
    (await call("ConfirmContactMerge", { ...input, previewHash: preview.body.result.previewHash }))
      .status,
  ).not.toBe(200);
  expect((await storage.getDocument("tancrm_contact", secondary.id))?.deletedAt).toBeNull();
  expect((await storage.getDocument("tancrm_contact", primary.id))?.doc._revision).toBe(
    primary.revision,
  );
  expect(await storage.getDocument("tancrm_contact_merge", secondary.id)).toBeNull();
  expect(
    (await (await fixture.call("tancrmContactCompanies", { contactId: primary.id })).json()).result
      .items,
  ).toHaveLength(0);
});

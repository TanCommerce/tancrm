import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getStorage } from "@tanstack/cms-core/server";
import { saveContact } from "../src/contacts.ts";
import { previewContactMerge, confirmContactMerge } from "../src/contact-merging.ts";
import { createContactNote, getContactTimeline } from "../src/contact-timeline.ts";
import { exportPublicCmsContent } from "../src/public-transfer.ts";
import { item, setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("records private attributed notes once and orders them with incoming activity", async () => {
  const contact = await saveContact(
    { name: "Timeline", email: "timeline@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const input = { contactId: contact.id, noteKey: crypto.randomUUID(), body: "Internal note" };
  const first = await createContactNote("site-a", "staff", input);
  expect(await createContactNote("site-a", "staff", input)).toEqual(first);
  const concurrent = await Promise.all(
    Array.from({ length: 3 }, () => createContactNote("site-a", "staff", input)),
  );
  expect(concurrent).toEqual([first, first, first]);
  await expect(exportPublicCmsContent(["tancrm_contact_note"])).rejects.toThrow();
  expect(JSON.stringify(await exportPublicCmsContent([]))).not.toContain("Internal note");
  await expect(
    createContactNote("site-a", "staff", { ...input, body: "Different" }),
  ).rejects.toThrow();
  await fixture.seedLinkForSource("timeline-subject", contact.id);
  await fixture.createAdapter().receive(
    fixture.request(
      item("timeline-item", {
        subject: "timeline-subject",
        occurredAt: "2020-01-01T00:00:00.000Z",
      }),
    ),
  );
  const page = await getContactTimeline("site-a", { contactId: contact.id, offset: 0, limit: 1 });
  const full = await getContactTimeline("site-a", { contactId: contact.id, offset: 0, limit: 10 });
  expect(full.items).toContainEqual(first);
  expect(page.hasMore).toBe(true);
  const all = await getContactTimeline("site-a", { contactId: contact.id, offset: 0, limit: 10 });
  expect(all.items.filter((item) => item.kind === "activity")).toMatchObject([
    { kind: "activity", contactId: contact.id },
  ]);
  await expect(
    getContactTimeline("site-b", { contactId: contact.id, offset: 0, limit: 10 }),
  ).rejects.toThrow();
});

it("preserves original note attribution across chained contact merges", async () => {
  const contacts = await Promise.all(
    ["a", "b", "c"].map((letter) =>
      saveContact(
        { name: letter, email: "timeline-merge-" + letter + "@example.test" },
        "staff",
        undefined,
        "site-a",
      ),
    ),
  );
  const [a, b, c] = contacts;
  await createContactNote("site-a", "staff", {
    contactId: c!.id,
    noteKey: crypto.randomUUID(),
    body: "Source history",
  });
  async function merge(primaryId: string, secondaryId: string) {
    const preview = await previewContactMerge("site-a", { primaryId, secondaryId });
    await confirmContactMerge("site-a", "staff", {
      primaryId,
      secondaryId,
      primaryRevision: preview.primaryRevision,
      secondaryRevision: preview.secondaryRevision,
      previewHash: preview.previewHash,
    });
  }
  await merge(b!.id, c!.id);
  await merge(a!.id, b!.id);
  const page = await getContactTimeline("site-a", { contactId: a!.id, offset: 0, limit: 10 });
  expect(page.items.filter((item) => item.kind === "note")).toMatchObject([
    { kind: "note", contactId: c!.id, body: "Source history" },
  ]);
  await expect(
    getContactTimeline("site-a", { contactId: c!.id, offset: 0, limit: 10 }),
  ).rejects.toThrow();
});

it("requires current read and write grants for private notes", async () => {
  const contact = await saveContact(
    { name: "Private timeline", email: "timeline-private@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmGetContactTimeline", { contactId: contact.id })).status).toBe(
      200,
    );
    expect(
      (
        await fixture.call("tancrmCreateContactNote", {
          contactId: contact.id,
          noteKey: crypto.randomUUID(),
          body: "Secret",
        })
      ).status,
    ).toBe(403);
    fixture.grants.delete("read");
    expect((await fixture.call("tancrmGetContactTimeline", { contactId: contact.id })).status).toBe(
      403,
    );
  } finally {
    fixture.grants.add("read");
    fixture.grants.add("write");
  }
});

it("rejects cyclic merge history instead of exposing an ambiguous timeline", async () => {
  const contact = await saveContact(
    { name: "Cycle", email: "timeline-cycle@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const storage = await getStorage();
  const now = new Date().toISOString();
  await storage.putDocument(
    {
      collection: "tancrm_contact_merge",
      id: contact.id,
      updatedAt: now,
      doc: {
        siteId: "site-a",
        primaryId: contact.id,
        secondaryId: contact.id,
        receipt: {},
      },
    },
    {
      published: false,
      locale: "en",
      slug: null,
      title: contact.id,
      publishAt: null,
      unpublishAt: null,
      deletedAt: null,
    },
  );
  await expect(getContactTimeline("site-a", { contactId: contact.id })).rejects.toThrow();
});

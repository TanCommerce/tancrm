import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { previewContactMerge, confirmContactMerge } from "../src/contact-merging.ts";
import { getContactTags, listTags, saveContactTag, setContactTags } from "../src/contact-tags.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("keeps shared labels unique, site scoped and stable across rename and archive", async () => {
  const contact = await saveContact(
    { name: "Tagged", email: "tagged@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const tag = await saveContactTag("site-a", "staff", { label: " Priority ", revision: 0 });
  await expect(
    saveContactTag("site-a", "staff", { label: "priority", revision: 0 }),
  ).rejects.toThrow();
  const other = await saveContactTag("site-b", "staff", { label: "priority", revision: 0 });
  await expect(
    setContactTags("site-a", "staff", { contactId: contact.id, revision: 0, tagIds: [other.id] }),
  ).rejects.toThrow();
  const assigned = await setContactTags("site-a", "staff", {
    contactId: contact.id,
    revision: 0,
    tagIds: [tag.id],
  });
  expect(
    await setContactTags("site-a", "staff", {
      contactId: contact.id,
      revision: 0,
      tagIds: [tag.id],
    }),
  ).toEqual(assigned);
  const renamed = await saveContactTag("site-a", "staff", {
    id: tag.id,
    label: "VIP",
    revision: tag.revision,
  });
  expect((await getContactTags("site-a", contact.id)).tags).toMatchObject([
    { id: tag.id, label: "VIP" },
  ]);
  await expect(
    saveContactTag("site-a", "staff", { id: tag.id, label: "Old", revision: tag.revision }),
  ).rejects.toThrow();
  await saveContactTag("site-a", "staff", {
    id: tag.id,
    label: "VIP",
    revision: renamed.revision,
    state: "archived",
  });
  expect((await getContactTags("site-a", contact.id)).tags).toEqual([]);
  await expect(
    setContactTags("site-a", "staff", {
      contactId: contact.id,
      revision: assigned.revision,
      tagIds: [tag.id],
    }),
  ).rejects.toThrow();
  await expect(saveContactTag("site-a", "staff", { label: "vip", revision: 0 })).rejects.toThrow();
  expect((await listTags("site-b")).map((t) => t.id)).toEqual([other.id]);
});

it("retains source memberships and copies active tags through a guarded merge", async () => {
  const a = await saveContact(
    { name: "A", email: "tag-merge-a@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const b = await saveContact(
    { name: "B", email: "tag-merge-b@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const tag = await saveContactTag("site-a", "staff", { label: "Merge tag", revision: 0 });
  const pair = { primaryId: a.id, secondaryId: b.id };
  const preview = await previewContactMerge("site-a", pair);
  await setContactTags("site-a", "staff", { contactId: b.id, revision: 0, tagIds: [tag.id] });
  const confirm = (p: typeof preview) => ({
    ...pair,
    primaryRevision: p.primaryRevision,
    secondaryRevision: p.secondaryRevision,
    previewHash: p.previewHash,
  });
  await expect(confirmContactMerge("site-a", "staff", confirm(preview))).rejects.toThrow();
  const updated = await previewContactMerge("site-a", pair);
  await confirmContactMerge("site-a", "staff", confirm(updated));
  expect((await getContactTags("site-a", a.id)).tags).toMatchObject([{ id: tag.id }]);
  await expect(getContactTags("site-a", b.id)).rejects.toThrow();
});

it("requires current staff grants and denies cross-site reads through the API", async () => {
  const tag = await saveContactTag("site-a", "staff", { label: "Private", revision: 0 });
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmListTags", {})).status).toBe(200);
    expect(
      (
        await fixture.call("tancrmSaveContactTag", {
          id: tag.id,
          label: "Changed",
          revision: tag.revision,
        })
      ).status,
    ).toBe(403);
    fixture.grants.delete("read");
    expect((await fixture.call("tancrmListTags", {})).status).toBe(403);
  } finally {
    fixture.grants.add("read");
    fixture.grants.add("write");
  }
});

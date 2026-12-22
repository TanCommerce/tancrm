import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { saveContactTag, setContactTags } from "../src/contact-tags.ts";
import {
  getSegment,
  previewSegment,
  previewSavedSegment,
  saveSegment,
} from "../src/contact-segments.ts";
import { item, setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("previews all and any conditions and recalculates saved membership", async () => {
  const a = await saveContact(
    { name: "Segment Alpha", email: "segment-a@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const b = await saveContact(
    { name: "Segment Beta", email: "segment-b@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const tag = await saveContactTag("site-a", "staff", { label: "Segment tag", revision: 0 });
  await setContactTags("site-a", "staff", { contactId: a.id, revision: 0, tagIds: [tag.id] });
  const definition = {
    mode: "all" as const,
    conditions: [
      { field: "name" as const, operator: "contains" as const, value: "Segment" },
      { field: "tag" as const, operator: "has" as const, value: tag.id },
    ],
  };
  expect((await previewSegment("site-a", definition)).items.map((c) => c.id)).toEqual([a.id]);
  const saved = await saveSegment("site-a", "staff", {
    ...definition,
    name: "Tagged segment",
    revision: 0,
  });
  await setContactTags("site-a", "staff", { contactId: b.id, revision: 0, tagIds: [tag.id] });
  expect(
    (await previewSegment("site-a", (await getSegment("site-a", saved.id)).definition)).items
      .map((c) => c.id)
      .sort(),
  ).toEqual([a.id, b.id].sort());
  expect(
    (await previewSegment("site-a", { ...definition, mode: "any" })).items.length,
  ).toBeGreaterThanOrEqual(2);
  await expect(getSegment("site-b", saved.id)).rejects.toThrow();
  await expect(
    saveSegment("site-a", "staff", { ...definition, name: "Changed", id: saved.id, revision: 0 }),
  ).rejects.toThrow();
  await saveContactTag("site-a", "staff", {
    id: tag.id,
    label: tag.label,
    revision: tag.revision,
    state: "archived",
  });
  await expect(
    previewSegment("site-a", {
      mode: "all",
      conditions: [{ field: "tag", operator: "lacks", value: tag.id }],
    }),
  ).rejects.toThrow();
});

it("distinguishes missing contact dates and honors inclusive and exclusive boundaries", async () => {
  const a = await saveContact(
    { name: "Date Alpha", email: "segment-date@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  await fixture.seedLinkForSource("segment-date-subject", a.id);
  await fixture.createAdapter().receive(
    fixture.request(
      item("segment-date", {
        subject: "segment-date-subject",
        occurredAt: "2020-01-01T00:00:00.000Z",
      }),
    ),
  );
  const find = async (condition: {
    field: "lastContact";
    operator: "range" | "missing";
    value?: string;
    end?: string;
  }) =>
    (
      await previewSegment("site-a", {
        mode: "all",
        conditions: [{ field: "name", operator: "equal", value: "Date Alpha" }, condition],
      })
    ).items;
  expect(
    await find({
      field: "lastContact",
      operator: "range",
      value: "2020-01-01T00:00:00.000Z",
      end: "2020-01-02T00:00:00.000Z",
    }),
  ).toHaveLength(1);
  expect(
    await find({
      field: "lastContact",
      operator: "range",
      value: "2019-12-31T00:00:00.000Z",
      end: "2020-01-01T00:00:00.000Z",
    }),
  ).toHaveLength(0);
  expect(await find({ field: "lastContact", operator: "missing" })).toHaveLength(0);
  const noContact = await saveContact(
    { name: "Missing contact date", email: "segment-missing@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const missing = await previewSegment("site-a", {
    mode: "all",
    conditions: [
      { field: "name", operator: "equal", value: noContact.name },
      { field: "lastContact", operator: "missing" },
    ],
  });
  expect(missing.items.map((c) => c.id)).toEqual([noContact.id]);
  await expect(
    previewSegment("site-a", {
      mode: "all",
      conditions: [
        {
          field: "created",
          operator: "range",
          value: "2021-01-01T00:00:00Z",
          end: "2020-01-01T00:00:00Z",
        },
      ],
    }),
  ).rejects.toThrow();
  expect(
    (
      await previewSegment("site-a", {
        mode: "all",
        conditions: [
          { field: "created", operator: "after", value: "2000-01-01T00:00:00.000Z" },
          { field: "name", operator: "equal", value: "Date Alpha" },
        ],
      })
    ).items,
  ).toHaveLength(1);
});

it("requires current staff permissions for segment operations", async () => {
  const definition = {
    mode: "all",
    conditions: [{ field: "status", operator: "equal", value: "lead" }],
  };
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmPreviewSegment", { definition })).status).toBe(200);
    expect(
      (await fixture.call("tancrmSaveSegment", { ...definition, name: "Private", revision: 0 }))
        .status,
    ).toBe(403);
    fixture.grants.delete("read");
    expect((await fixture.call("tancrmPreviewSegment", { definition })).status).toBe(403);
  } finally {
    fixture.grants.add("read");
    fixture.grants.add("write");
  }
});

it("refreshes a saved segment from current related records without publishing partial results", async () => {
  const contact = await saveContact(
    { name: "Refresh", email: "refresh@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const tag = await saveContactTag("site-a", "staff", { label: "Refresh tag", revision: 0 });
  const saved = await saveSegment("site-a", "staff", {
    name: "Refresh segment",
    revision: 0,
    mode: "all",
    conditions: [{ field: "tag", operator: "has", value: tag.id }],
  });
  expect((await previewSavedSegment("site-a", saved.id)).total).toBe(0);
  await setContactTags("site-a", "staff", { contactId: contact.id, revision: 0, tagIds: [tag.id] });
  const refreshed = await previewSavedSegment("site-a", saved.id);
  expect(refreshed).toMatchObject({
    segmentRevision: saved.revision,
    total: 1,
    items: [{ id: contact.id }],
  });
  await expect(previewSavedSegment("site-b", saved.id)).rejects.toThrow();
  await saveContactTag("site-a", "staff", {
    id: tag.id,
    label: tag.label,
    revision: tag.revision,
    state: "archived",
  });
  await expect(previewSavedSegment("site-a", saved.id)).rejects.toThrow();
  expect((await getSegment("site-a", saved.id)).revision).toBe(saved.revision);
});

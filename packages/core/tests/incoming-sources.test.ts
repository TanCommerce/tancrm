import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getContact } from "../src/contacts.ts";
import {
  createIncomingSourceFixtures,
  incomingSourceDefinitions,
} from "./fixtures/incoming-sources.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;

beforeAll(async () => {
  fixture = await setupIncomingFixture();
});

afterAll(async () => {
  await fixture?.cleanup();
});

it("runs the linked, email-only, contradictory, ambiguous and revoked S5 cases for each source type", async () => {
  for (const definition of incomingSourceDefinitions) {
    const sources = createIncomingSourceFixtures(fixture);
    const source = sources.find((candidate) => candidate.name === definition.name);
    if (!source) throw new Error(`Missing source fixture for ${definition.name}.`);

    await source.seedLink("verified-subject", fixture.contactA.id);
    await source.seedLink("other-contact-subject", fixture.contactB.id);
    await source.seedLink("revoked-subject", fixture.contactA.id, "revoked");
    await source.seedLink("ambiguous-subject", fixture.contactA.id);
    await source.seedLink("ambiguous-subject", fixture.contactB.id);
  }

  const contactsBefore = [
    await getContact(fixture.contactA.id),
    await getContact(fixture.contactB.id),
  ];
  const grantsBefore = new Set(fixture.grants);
  const before = await fixture.counts();
  const sources = createIncomingSourceFixtures(fixture);
  const scenarios = [
    {
      suffix: "verified",
      overrides: { subject: "verified-subject" },
      disposition: "linked",
      reason: "verified",
    },
    {
      suffix: "email-only",
      overrides: { subject: "email-only-subject", email: "a@example.test" },
      disposition: "pending",
      reason: "email-only",
    },
    {
      suffix: "contradictory",
      overrides: {
        subject: "verified-subject",
        additionalSubjects: ["other-contact-subject"],
      },
      disposition: "pending",
      reason: "contradictory",
    },
    {
      suffix: "ambiguous",
      overrides: { subject: "ambiguous-subject" },
      disposition: "pending",
      reason: "ambiguous",
    },
    {
      suffix: "revoked",
      overrides: { subject: "revoked-subject", email: "a@example.test" },
      disposition: "pending",
      reason: "revoked",
    },
  ] as const;

  const expected = new Map<string, { disposition: string; reason: string }>();
  for (const source of sources) {
    for (const scenario of scenarios) {
      const itemKey = `${source.sourceId}-${scenario.suffix}`;
      expected.set(itemKey, {
        disposition: scenario.disposition,
        reason: scenario.reason,
      });
      const request = source.request(itemKey, { ...scenario.overrides });
      const first = await source.adapter.receive(request);
      const immediateReplay = await source.adapter.receive(
        source.request(itemKey, { ...scenario.overrides }),
      );
      expect(first).toMatchObject({
        disposition: scenario.disposition,
        reason: scenario.reason,
        replayed: false,
      });
      expect(immediateReplay).toMatchObject({
        disposition: scenario.disposition,
        reason: scenario.reason,
        replayed: true,
      });
    }
  }

  const afterImmediateReplay = await fixture.counts();
  await fixture.restart();
  const restartedSources = createIncomingSourceFixtures(fixture);
  for (const source of restartedSources) {
    for (const scenario of scenarios) {
      const itemKey = `${source.sourceId}-${scenario.suffix}`;
      const result = await source.adapter.receive(
        source.request(itemKey, { ...scenario.overrides }),
      );
      expect(result).toMatchObject({ ...expected.get(itemKey), replayed: true });
    }
  }

  const afterRestartReplay = await fixture.counts();
  expect(afterImmediateReplay.items).toHaveLength(before.items.length + 15);
  expect(afterImmediateReplay.activities).toHaveLength(before.activities.length + 3);
  expect(afterRestartReplay).toEqual(afterImmediateReplay);
  expect(
    afterRestartReplay.items
      .filter((row) => row.doc.disposition === "linked")
      .map((row) => row.doc.itemKey),
  ).toHaveLength(3);
  expect(
    afterRestartReplay.activities.every((row) => row.doc.contactId === fixture.contactA.id),
  ).toBe(true);
  expect(await getContact(fixture.contactA.id)).toEqual(contactsBefore[0]);
  expect(await getContact(fixture.contactB.id)).toEqual(contactsBefore[1]);
  expect(fixture.grants).toEqual(grantsBefore);
});

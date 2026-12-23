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
    if (!source) {
      throw new Error(`Missing source fixture for ${definition.name}.`);
    }

    await source.seedLink("verified-subject", fixture.contactA.id);
    await source.seedLink("other-contact-subject", fixture.contactB.id);
    await source.seedLink("revoked-subject", fixture.contactA.id, "revoked");
    await source.seedLink("ambiguous-subject", fixture.contactA.id);
    await source.seedLink("ambiguous-subject", fixture.contactB.id);
  }

  const portalGrant = await fixture.call("tancrmCreatePortalGrant", {
    contactId: fixture.contactA.id,
    principalRef: "host-principal-s5-a",
  });
  expect(portalGrant.status).toBe(200);
  const consent = await fixture.call("tancrmRecordMarketingConsent", {
    contactId: fixture.contactA.id,
    eventKey: "s5-consent-a",
    purpose: "product-updates",
    channel: "email",
    decision: "granted",
    occurredAt: "2026-12-21T17:00:00.000Z",
    evidenceRef: "evidence:s5-fixture-a",
  });
  expect(consent.status).toBe(200);

  const contactsBefore = [
    await getContact(fixture.contactA.id, "site-a"),
    await getContact(fixture.contactB.id, "site-a"),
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
    const afterSource = await fixture.counts();
    expect(await getContact(fixture.contactA.id, "site-a")).toEqual(contactsBefore[0]);
    expect(await getContact(fixture.contactB.id, "site-a")).toEqual(contactsBefore[1]);
    expect(afterSource.portalGrants).toEqual(before.portalGrants);
    expect(afterSource.consents).toEqual(before.consents);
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
    const afterSourceReplay = await fixture.counts();
    expect(afterSourceReplay.portalGrants).toEqual(before.portalGrants);
    expect(afterSourceReplay.consents).toEqual(before.consents);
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
  for (const source of restartedSources) {
    const sourceItems = afterRestartReplay.items.filter(
      (row) => row.doc.sourceId === source.sourceId,
    );
    const sourceActivities = afterRestartReplay.activities.filter(
      (row) => row.doc.sourceId === source.sourceId,
    );
    expect(sourceItems).toHaveLength(5);
    expect(sourceItems.filter((row) => row.doc.disposition === "linked")).toHaveLength(1);
    expect(sourceItems.filter((row) => row.doc.disposition === "pending")).toHaveLength(4);
    expect(sourceActivities).toHaveLength(1);
    expect(sourceActivities[0]?.doc.contactId).toBe(fixture.contactA.id);
  }
  expect(
    afterRestartReplay.activities.every((row) => row.doc.contactId === fixture.contactA.id),
  ).toBe(true);
  expect(await getContact(fixture.contactA.id, "site-a")).toEqual(contactsBefore[0]);
  expect(await getContact(fixture.contactB.id, "site-a")).toEqual(contactsBefore[1]);
  expect(afterRestartReplay.portalGrants).toEqual(before.portalGrants);
  expect(afterRestartReplay.consents).toEqual(before.consents);
  expect(fixture.grants).toEqual(grantsBefore);

  const pendingBySource = restartedSources.map((source) => {
    const row = afterRestartReplay.items.find(
      (item) => item.doc.itemKey === `${source.sourceId}-email-only`,
    );
    if (!row) {
      throw new Error(`Missing pending ${source.name} S5 item.`);
    }
    return { sourceId: source.sourceId, id: row.id, itemKey: row.doc.itemKey };
  });

  fixture.grants.clear();
  fixture.grants.add("write");
  const deniedList = await fixture.call("tancrmListIncoming", { limit: 100, offset: 0 });
  expect(deniedList.status).toBe(403);
  const deniedListBody = await deniedList.text();
  expect(deniedListBody).not.toContain("form-submission-email-only");
  expect(deniedListBody).not.toContain("import-row-email-only");
  expect(deniedListBody).not.toContain("store-event-email-only");
  for (const pending of pendingBySource) {
    const denied = await fixture.call("tancrmGetIncoming", { id: pending.id });
    expect(denied.status).toBe(403);
    const body = await denied.text();
    expect(body).not.toContain(pending.itemKey);
    expect(body).not.toContain("a@example.test");
  }

  fixture.grants.add("read");
  const reviewList = await fixture.call("tancrmListIncoming", { limit: 100, offset: 0 });
  expect(reviewList.status).toBe(200);
  const reviewBody = (await reviewList.json()) as {
    result: { items: Array<{ id: string; sourceId: string; email?: string }> };
  };
  for (const pending of pendingBySource) {
    const listed = reviewBody.result.items.find((item) => item.id === pending.id);
    expect(listed).toMatchObject({ id: pending.id, sourceId: pending.sourceId });
    expect(listed).not.toHaveProperty("email");
    const detail = await fixture.call("tancrmGetIncoming", { id: pending.id });
    expect(detail.status).toBe(200);
    expect(await detail.json()).toMatchObject({
      result: { id: pending.id, sourceId: pending.sourceId, disposition: "pending" },
    });
  }
});

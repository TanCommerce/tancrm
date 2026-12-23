import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { origin, signIn } from "./fixture.ts";

test("composes private source adapters with staff review through the CMS API", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await signIn(context, "reader");

  const listed = await context.request.post(origin + "/api/cms/v1/ops/tancrmListIncoming", {
    data: { limit: 20, offset: 0 },
    headers: { origin },
  });
  expect(listed.status()).toBe(200);
  const listBody = (await listed.json()) as {
    result: {
      items: Array<{ id: string; sourceId: string; instanceId: string; disposition: string }>;
    };
  };
  const seeded = listBody.result.items.filter((item) =>
    ["forms-site-a", "import-row-site-a", "store-event-site-a"].includes(item.instanceId),
  );
  expect(seeded.map((item) => item.sourceId).sort()).toEqual([
    "forms",
    "import-row",
    "store-event",
  ]);
  const item = seeded.find((row) => row.sourceId === "forms");
  expect(item?.disposition).toBe("pending");
  if (!item) {
    throw new Error("The host fixture did not seed the form item.");
  }

  const detail = await context.request.post(origin + "/api/cms/v1/ops/tancrmGetIncoming", {
    data: { id: item.id },
    headers: { origin },
  });
  expect(detail.status()).toBe(200);
  expect(JSON.stringify(await detail.json())).not.toContain("payloadDigest");

  const readerWrite = await context.request.post(origin + "/api/cms/v1/ops/tancrmResolveIncoming", {
    data: { id: item.id, action: "dismiss" },
    headers: { origin },
  });
  expect(readerWrite.status()).toBe(403);

  await signIn(context, "writer");
  const rejectedTarget = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmResolveIncoming",
    {
      data: { id: item.id, action: "link", contactId: "00000000-0000-4000-8000-000000000000" },
      headers: { origin },
    },
  );
  expect(rejectedTarget.status()).toBe(404);
  const replay = await context.request.post(origin + "/api/cms/v1/ops/tancrmGetIncoming", {
    data: { id: item.id },
    headers: { origin },
  });
  expect(replay.status()).toBe(200);
  expect((await replay.json()).result.disposition).toBe("pending");
});

test("records contact-linked access and consent through the configured host", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await signIn(context, "writer");
  const suffix = randomUUID();
  const contactResponse = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmCreateContact",
    {
      data: { name: "Access consent fixture", email: `access-consent-${suffix}@example.test` },
      headers: { origin },
    },
  );
  expect(contactResponse.status()).toBe(200);
  const contact = (await contactResponse.json()).result as { id: string };

  const grantResponse = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmCreatePortalGrant",
    {
      data: { contactId: contact.id, principalRef: `portal:client-${suffix}` },
      headers: { origin },
    },
  );
  expect(grantResponse.status()).toBe(200);
  const grant = (await grantResponse.json()).result as { id: string; contactId: string };
  expect(grant.contactId).toBe(contact.id);

  const consentResponse = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmRecordMarketingConsent",
    {
      data: {
        contactId: contact.id,
        eventKey: `host-consent-${suffix}`,
        purpose: "product-updates",
        channel: "email",
        decision: "granted",
        occurredAt: "2026-12-21T17:00:00.000Z",
        evidenceRef: `fixture:host-consent-${suffix}`,
      },
      headers: { origin },
    },
  );
  expect(consentResponse.status()).toBe(200);
  const consent = (await consentResponse.json()).result as { id: string; contactId: string };
  expect(consent.contactId).toBe(contact.id);

  const listed = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmListMarketingConsentEvents",
    { data: { contactId: contact.id }, headers: { origin } },
  );
  expect(listed.status()).toBe(200);
  expect((await listed.json()).result.items).toEqual(
    expect.arrayContaining([expect.objectContaining({ id: consent.id })]),
  );
});

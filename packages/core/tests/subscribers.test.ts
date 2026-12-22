import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { recordMarketingConsent } from "../src/incoming.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { getSubscribers, exportSubscribers } from "../src/subscribers.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
it("reconciles address-bound consent without resurrecting withdrawals or reused addresses", async () => {
  const site = "subscribers";
  const a = await saveContact(
    { name: "A", email: "subscriber-a@example.test" },
    "staff",
    undefined,
    site,
  );
  await updateFeatureControls(site, "staff", { key: "mailpoet", enabled: true, revision: 0 });
  const grant = {
    contactId: a.id,
    eventKey: "grant-1",
    purpose: "newsletter",
    channel: "email",
    decision: "granted" as const,
    occurredAt: "2025-01-01T00:00:00.000Z",
    evidenceRef: "proof-1",
    email: a.email,
  };
  await recordMarketingConsent(site, "staff", grant);
  expect((await getSubscribers(site, { purpose: "newsletter" })).items).toHaveLength(1);
  const changed = await saveContact(
    { name: "A", email: "new-a@example.test" },
    "staff",
    { id: a.id, revision: a.revision },
    site,
  );
  await saveContact({ name: "B", email: a.email }, "staff", undefined, site);
  expect((await getSubscribers(site, { purpose: "newsletter" })).items).toHaveLength(0);
  await recordMarketingConsent(site, "staff", {
    ...grant,
    eventKey: "grant-2",
    email: changed.email,
    occurredAt: "2025-02-01T00:00:00.000Z",
  });
  await recordMarketingConsent(site, "staff", {
    ...grant,
    eventKey: "withdraw",
    decision: "withdrawn",
    occurredAt: "2025-03-01T00:00:00.000Z",
  });
  await recordMarketingConsent(site, "staff", grant);
  expect((await exportSubscribers(site, { purpose: "newsletter" })).count).toBe(0);
});

import {
  getContactMailSuppression,
  setContactMailSuppression,
} from "../src/contact-mail-suppression.ts";
it("excludes suppressed contacts even with valid consent and gates disabled workflows", async () => {
  const site = "subscriber-suppression";
  const contact = await saveContact(
    { name: "Suppressed", email: "suppressed@example.test" },
    "staff",
    undefined,
    site,
  );
  await expect(getSubscribers(site, { purpose: "newsletter" })).rejects.toThrow();
  await updateFeatureControls(site, "staff", { key: "mailpoet", enabled: true, revision: 0 });
  await recordMarketingConsent(site, "staff", {
    contactId: contact.id,
    email: contact.email,
    eventKey: "grant",
    purpose: "newsletter",
    channel: "email",
    decision: "granted",
    occurredAt: "2025-01-01T00:00:00.000Z",
    evidenceRef: "proof",
  });
  const current = await getContactMailSuppression(site, { contactId: contact.id });
  await setContactMailSuppression(site, "staff", {
    contactId: contact.id,
    suppressed: true,
    eventKey: "suppress",
    version: current.version,
    reviewedInherited: [],
    evidenceRef: "proof",
  });
  expect((await getSubscribers(site, { purpose: "newsletter" })).total).toBe(0);
});

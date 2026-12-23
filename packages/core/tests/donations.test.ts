import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { recordDonation, listDonations, listDonationEvents } from "../src/donations.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
it("deduplicates donation events and preserves refund and site boundaries", async () => {
  const site = "donation-site";
  const contact = await saveContact(
    { name: "Donor", email: "donor@example.test" },
    "staff",
    undefined,
    site,
  );
  const input = {
    contactId: contact.id,
    donationKey: "donation-1",
    eventKey: "event-1",
    currency: "USD",
    amountMinor: 10_000,
    refundedMinor: 0,
    status: "completed" as const,
    occurredAt: "2025-01-01T00:00:00.000Z",
  };
  await expect(recordDonation(site, "staff", input)).rejects.toThrow();
  await updateFeatureControls(site, "staff", { key: "givewp", enabled: true, revision: 0 });
  const first = await recordDonation(site, "staff", input);
  expect(await recordDonation(site, "staff", input)).toMatchObject({
    id: first.id,
    replayed: true,
  });
  await expect(recordDonation(site, "staff", { ...input, amountMinor: 20_000 })).rejects.toThrow();
  const refund = {
    ...input,
    eventKey: "refund-1",
    status: "partially-refunded" as const,
    refundedMinor: 3000,
    occurredAt: "2025-02-01T00:00:00.000Z",
  };
  await recordDonation(site, "staff", refund);
  await recordDonation(site, "staff", refund);
  await expect(
    recordDonation(site, "staff", { ...input, eventKey: "old-event" }),
  ).rejects.toThrow();
  const full = {
    ...refund,
    eventKey: "refund-2",
    status: "refunded" as const,
    refundedMinor: 10_000,
    occurredAt: "2025-03-01T00:00:00.000Z",
  };
  await recordDonation(site, "staff", full);
  await expect(
    recordDonation(site, "staff", { ...refund, eventKey: "late-refund" }),
  ).rejects.toThrow();
  expect((await listDonations(site, { contactId: contact.id })).items).toHaveLength(1);
  expect(await listDonationEvents(site, first.id)).toHaveLength(3);
  await updateFeatureControls("other-donation-site", "staff", {
    key: "givewp",
    enabled: true,
    revision: 0,
  });
  await expect(recordDonation("other-donation-site", "staff", input)).rejects.toThrow();
});

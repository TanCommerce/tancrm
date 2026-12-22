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

it("holds alias-only incoming activity and never grants access or consent", async () => {
  const owner = await saveContact(
    { name: "Alias owner", email: "primary-alias@example.test", status: "lead" },
    "fixture-owner",
    undefined,
    "site-a",
    undefined,
    ["incoming-alias@example.test"],
  );
  const before = await fixture.counts();
  const adapter = fixture.createAdapter();
  const payload = item("alias-only", {
    subject: "unknown-alias-subject",
    email: "incoming-alias@example.test",
  });
  expect(await adapter.receive(fixture.request(payload))).toMatchObject({
    disposition: "pending",
    reason: "email-only",
  });
  expect(await adapter.receive(fixture.request(payload))).toMatchObject({
    disposition: "pending",
    replayed: true,
  });
  const after = await fixture.counts();
  expect(after.activities).toEqual(before.activities);
  expect(after.portalGrants).toEqual(before.portalGrants);
  expect(after.consents).toEqual(before.consents);
  expect(after.links.some((link) => link.doc.contactId === owner.id)).toBe(false);
});

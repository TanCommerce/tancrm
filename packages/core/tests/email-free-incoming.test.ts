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

it("never links an unbound source to contacts with blank email", async () => {
  const first = await saveContact(
    { name: "Blank A", email: "", status: "lead" },
    "fixture",
    undefined,
    "site-a",
    undefined,
    undefined,
    true,
  );
  const second = await saveContact(
    { name: "Blank B", email: "", status: "lead" },
    "fixture",
    undefined,
    "site-a",
    undefined,
    undefined,
    true,
  );
  expect(first.id).not.toBe(second.id);
  const before = await fixture.counts();
  const adapter = fixture.createAdapter();
  const payload = item("blank-email", { subject: "unbound-subject" });
  expect(await adapter.receive(fixture.request(payload))).toMatchObject({
    disposition: "pending",
    reason: "unbound",
  });
  expect(await adapter.receive(fixture.request(payload))).toMatchObject({
    disposition: "pending",
    replayed: true,
  });
  const after = await fixture.counts();
  expect(after.activities).toEqual(before.activities);
  expect(after.portalGrants).toEqual(before.portalGrants);
  expect(after.consents).toEqual(before.consents);
});

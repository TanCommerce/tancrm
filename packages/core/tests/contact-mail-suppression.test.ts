import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { setupIncomingReviewFixture } from "./fixtures/incoming-review.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingReviewFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingReviewFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const staff = { userId: "suppression-staff", cmsRole: "test_both" };
async function call(name: string, input: object, options = staff) {
  const response = await fixture.call("tancrm" + name, input, options);
  return { status: response.status, body: await response.json() };
}
async function state(contactId: string) {
  const result = await call("GetContactMailSuppression", { contactId });
  expect(result.status).toBe(200);
  return result.body.result as {
    suppressed: boolean;
    version: string;
    revision: number;
    inherited: Array<string>;
  };
}
async function change(
  contactId: string,
  suppressed: boolean,
  eventKey: string,
  current: Awaited<ReturnType<typeof state>>,
) {
  return call("SetContactMailSuppression", {
    contactId,
    suppressed,
    eventKey,
    version: current.version,
    reviewedInherited: suppressed ? [] : current.inherited,
    evidenceRef: "evidence:" + eventKey,
  });
}
it("requires current grants, attributes changes and safely replays without transferring email preferences", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const person = await saveContact(
    { name: "Suppression A", email: "suppression-a@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const initial = await state(person.id);
  expect(initial.suppressed).toBe(false);
  const saved = await change(person.id, true, "suppress-a", initial);
  expect(saved.status).toBe(200);
  expect((await change(person.id, true, "suppress-a", initial)).status).toBe(200);
  expect((await change(person.id, false, "stale-clear", initial)).status).toBe(409);
  expect((await state(person.id)).suppressed).toBe(true);
  const changed = await saveContact(
    { name: "Suppression A", email: "suppression-new@example.test", status: "lead" },
    "fixture",
    { id: person.id, revision: person.revision },
    "site-a",
  );
  const other = await saveContact(
    { name: "Suppression B", email: "suppression-a@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  expect(changed.id).toBe(person.id);
  expect((await state(other.id)).suppressed).toBe(false);
  expect((await state(person.id)).suppressed).toBe(true);
  fixture.setGrants(staff.userId, ["read"]);
  expect((await change(person.id, false, "denied-clear", await state(person.id))).status).toBe(403);
  fixture.setGrants(staff.userId, ["write"]);
  expect((await call("GetContactMailSuppression", { contactId: person.id })).status).toBe(403);
  fixture.setGrants(staff.userId, []);
  expect((await call("GetContactMailSuppression", { contactId: person.id })).status).toBe(403);
  fixture.setGrants(staff.userId, ["read", "write"]);
});
it("requires explicit review of merged suppressions and invalidates stale snapshots", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const primary = await saveContact(
    { name: "Primary suppression", email: "suppression-primary@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const secondary = await saveContact(
    { name: "Secondary suppression", email: "suppression-secondary@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  expect(
    (await change(secondary.id, true, "suppress-secondary", await state(secondary.id))).status,
  ).toBe(200);
  const before = await state(primary.id);
  const preview = await call("PreviewContactMerge", {
    primaryId: primary.id,
    secondaryId: secondary.id,
  });
  expect(preview.status).toBe(200);
  const merged = await call("ConfirmContactMerge", {
    primaryId: primary.id,
    secondaryId: secondary.id,
    primaryRevision: primary.revision,
    secondaryRevision: secondary.revision,
    previewHash: preview.body.result.previewHash,
  });
  expect(merged.status).toBe(200);
  const after = await state(primary.id);
  expect(after.suppressed).toBe(true);
  expect(after.inherited).toHaveLength(1);
  expect((await change(primary.id, false, "old-snapshot", before)).status).toBe(409);
  expect((await change(primary.id, false, "reviewed-clear", after)).status).toBe(200);
  expect((await state(primary.id)).suppressed).toBe(false);
  const incomplete = await call("SetContactMailSuppression", {
    contactId: primary.id,
    suppressed: false,
    eventKey: "incomplete",
    evidenceRef: "evidence:incomplete",
    version: (await state(primary.id)).version,
    reviewedInherited: [],
  });
  expect(incomplete.status).toBe(409);
});
it("keeps attributed history private and rejects cross-site access and conflicting replays", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const person = await saveContact(
    { name: "History suppression", email: "suppression-history@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const initial = await state(person.id);
  expect((await change(person.id, true, "history-set", initial)).status).toBe(200);
  expect(
    (
      await call("SetContactMailSuppression", {
        contactId: person.id,
        suppressed: false,
        eventKey: "history-set",
        evidenceRef: "evidence:history-set",
        version: initial.version,
        reviewedInherited: [],
      })
    ).status,
  ).toBe(409);
  expect((await change(person.id, false, "history-clear", await state(person.id))).status).toBe(
    200,
  );
  const history = await call("ListContactMailSuppression", { contactId: person.id });
  expect(history.status).toBe(200);
  expect(history.body.result.items).toEqual([
    expect.objectContaining({ revision: 2, suppressed: false, actor: staff.userId }),
    expect.objectContaining({ revision: 1, suppressed: true, actor: staff.userId }),
  ]);
  const crossSite = await fixture.call(
    "tancrmGetContactMailSuppression",
    { contactId: person.id },
    { ...staff, siteId: "site-b" },
  );
  expect(crossSite.status).toBe(404);
});

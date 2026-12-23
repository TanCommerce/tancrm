import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { processContactMail, reconcileContactMailDelivery } from "../src/server.ts";
import { setupIncomingReviewFixture } from "./fixtures/incoming-review.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingReviewFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingReviewFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const staff = { userId: "mail-staff", cmsRole: "test_both" };
async function call(name: string, data: object) {
  const response = await fixture.call("tancrm" + name, data, staff);
  return { status: response.status, body: await response.json() };
}
async function person(name: string) {
  return saveContact(
    { name, email: crypto.randomUUID() + "@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
}
function provider() {
  const receipts = new Map<string, string>();
  const sent: Array<string> = [];
  let interrupt = false;
  return {
    sent,
    interrupt: () => {
      interrupt = true;
    },
    lookup: async ({ effectKey }: { effectKey: string }) =>
      receipts.has(effectKey)
        ? { state: "accepted" as const, receipt: receipts.get(effectKey)! }
        : { state: "absent" as const },
    send: async ({ effectKey, to }: { effectKey: string; to: string }) => {
      sent.push(to);
      receipts.set(effectKey, "receipt:" + sent.length);
      if (interrupt) {
        interrupt = false;
        throw new Error("response lost");
      }
      return { state: "accepted" as const, receipt: receipts.get(effectKey)! };
    },
  };
}
async function schedule(
  contact: Awaited<ReturnType<typeof person>>,
  kind: "transactional" | "marketing" = "transactional",
) {
  const input = {
    contactId: contact.id,
    contactRevision: contact.revision,
    requestKey: crypto.randomUUID(),
    kind,
    purpose: "updates",
    subject: "Your update",
    body: "Private message",
  };
  const result = await call("ScheduleContactMail", input);
  expect(result.status).toBe(200);
  return { input, id: result.body.result.id as string };
}
it("reconciles a lost provider response without duplicate delivery", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const contact = await person("Mail recipient");
  const scheduled = await schedule(contact);
  expect((await call("ScheduleContactMail", scheduled.input)).body.result.id).toBe(scheduled.id);
  expect((await call("ScheduleContactMail", { ...scheduled.input, body: "changed" })).status).toBe(
    409,
  );
  const mail = provider();
  mail.interrupt();
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    provider: mail,
    authorizeSender: async () => true,
  });
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    provider: mail,
    authorizeSender: async () => true,
    now: new Date(Date.now() + 120_000).toISOString(),
  });
  expect(mail.sent).toEqual([contact.email]);
  const history = await call("ListContactMail", { contactId: contact.id });
  expect(history.body.result.items).toEqual([
    expect.objectContaining({ id: scheduled.id, state: "accepted" }),
  ]);
});
it("blocks a scheduled marketing message after consent withdrawal and blocks suppression", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const contact = await person("Marketing recipient");
  const consent = {
    contactId: contact.id,
    email: contact.email,
    purpose: "updates",
    channel: "email",
    evidenceRef: "evidence:consent",
  };
  expect(
    (
      await call("RecordMarketingConsent", {
        ...consent,
        eventKey: "grant-" + contact.id,
        decision: "granted",
        occurredAt: new Date(Date.now() - 2000).toISOString(),
      })
    ).status,
  ).toBe(200);
  await schedule(contact, "marketing");
  expect(
    (
      await call("RecordMarketingConsent", {
        ...consent,
        eventKey: "withdraw-" + contact.id,
        decision: "withdrawn",
        occurredAt: new Date(Date.now() - 1000).toISOString(),
      })
    ).status,
  ).toBe(200);
  const mail = provider();
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    provider: mail,
    authorizeSender: async () => true,
  });
  expect(mail.sent).toEqual([]);
  expect(
    (await call("ListContactMail", { contactId: contact.id })).body.result.items[0].state,
  ).toBe("skipped");
});
it("rechecks suppression, address changes and sender access before sending", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const contact = await person("Suppressed recipient");
  await schedule(contact);
  const current = (await call("GetContactMailSuppression", { contactId: contact.id })).body.result;
  expect(
    (
      await call("SetContactMailSuppression", {
        contactId: contact.id,
        suppressed: true,
        version: current.version,
        reviewedInherited: [],
        eventKey: crypto.randomUUID(),
        evidenceRef: "evidence:block",
      })
    ).status,
  ).toBe(200);
  const mail = provider();
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    provider: mail,
    authorizeSender: async () => true,
  });
  expect(mail.sent).toEqual([]);
  const other = await person("Changed recipient");
  await schedule(other);
  await saveContact(
    { name: "Changed recipient", email: crypto.randomUUID() + "@example.test", status: "lead" },
    "fixture",
    { id: other.id, revision: other.revision },
    "site-a",
  );
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    provider: mail,
    authorizeSender: async () => true,
  });
  expect(mail.sent).toEqual([]);
  const revoked = await person("Revoked sender");
  await schedule(revoked);
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    provider: mail,
    authorizeSender: async () => false,
  });
  expect(mail.sent).toEqual([]);
});
it("requires unambiguous purpose consent and ignores other transports", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const contact = await person("No marketing consent");
  const input = {
    contactId: contact.id,
    contactRevision: contact.revision,
    requestKey: crypto.randomUUID(),
    kind: "marketing",
    purpose: "updates",
    subject: "News",
    body: "Private",
  };
  expect((await call("ScheduleContactMail", input)).status).toBe(409);
  const at = new Date(Date.now() - 1000).toISOString();
  const consent = {
    contactId: contact.id,
    email: contact.email,
    purpose: "updates",
    channel: "email",
    occurredAt: at,
    evidenceRef: "evidence:tie",
  };
  await call("RecordMarketingConsent", {
    ...consent,
    eventKey: crypto.randomUUID(),
    decision: "granted",
  });
  await call("RecordMarketingConsent", {
    ...consent,
    eventKey: crypto.randomUUID(),
    decision: "withdrawn",
  });
  expect((await call("ScheduleContactMail", input)).status).toBe(409);
  await schedule(contact);
  const mail = provider();
  await processContactMail({
    siteId: "site-a",
    transportId: "other-mail",
    provider: mail,
    authorizeSender: async () => true,
  });
  expect(mail.sent).toEqual([]);
});
it("keeps unknown provider results uncertain and never sends without authoritative absence", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const contact = await person("Unknown provider");
  await schedule(contact);
  const mail = provider();
  const unknown = { ...mail, lookup: async () => ({ state: "unknown" as const }) };
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    provider: unknown,
    authorizeSender: async () => true,
  });
  expect(mail.sent).toEqual([]);
  expect(
    (await call("ListContactMail", { contactId: contact.id })).body.result.items[0].state,
  ).toBe("uncertain");
});

it("requires configured transport and distinguishes accepted from delivered", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const contact = await person("Receipt recipient");
  const scheduled = await schedule(contact);
  const denied = await fixture.call("tancrmScheduleContactMail", scheduled.input, {
    ...staff,
    siteId: "site-b",
  });
  expect(denied.status).toBe(501);
  const mail = provider();
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    provider: mail,
    authorizeSender: async () => true,
  });
  const accepted = (await call("ListContactMail", { contactId: contact.id })).body.result.items[0];
  expect(accepted.state).toBe("accepted");
  const delivered = await reconcileContactMailDelivery({
    siteId: "site-a",
    transportId: "test-mail",
    id: scheduled.id,
    provider: { ...mail, lookup: async () => ({ state: "delivered", receipt: accepted.receipt }) },
  });
  expect(delivered.state).toBe("delivered");
  expect(mail.sent).toHaveLength(1);
});

it("stops retrying a definitively rejected message after the attempt limit", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const contact = await person("Retry limit");
  await schedule(contact);
  let attempts = 0;
  const transport = {
    lookup: async () => ({ state: "absent" as const }),
    send: async () => {
      attempts++;
      return { state: "failed" as const, retryable: true };
    },
  };
  const start = Date.now();
  for (let n = 0; n < 6; n++) {
    await processContactMail({
      siteId: "site-a",
      transportId: "test-mail",
      provider: transport,
      authorizeSender: async () => true,
      now: new Date(start + n * 120_000).toISOString(),
    });
  }
  const item = (await call("ListContactMail", { contactId: contact.id })).body.result.items[0];
  expect(item).toMatchObject({ state: "failed", reason: "attempt-limit", attempts: 5 });
  expect(attempts).toBeGreaterThanOrEqual(5);
});

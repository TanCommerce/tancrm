import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { processContactMail, recordVerifiedContactMailOpen } from "../src/server.ts";
import { setupIncomingReviewFixture } from "./fixtures/incoming-review.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingReviewFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingReviewFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const staff = { userId: "open-staff", cmsRole: "test_both" };
it("records verified opens separately from acceptance and safely handles replay", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const person = await saveContact(
    { name: "Open recipient", email: crypto.randomUUID() + "@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const schedule = await fixture.call(
    "tancrmScheduleContactMail",
    {
      contactId: person.id,
      contactRevision: person.revision,
      requestKey: crypto.randomUUID(),
      kind: "transactional",
      purpose: "service-update",
      subject: "Update",
      body: "Private",
    },
    staff,
  );
  expect(schedule.status).toBe(200);
  const mailId = (await schedule.json()).result.id;
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    authorizeSender: async () => true,
    provider: {
      lookup: async () => ({ state: "absent" }),
      send: async () => ({ state: "accepted", receipt: "provider:receipt" }),
    },
  });
  const request = () =>
    new Request("https://host.example.test/mail/open", {
      method: "POST",
      headers: { "x-signature": "valid" },
    });
  const scope = { siteId: "site-a", transportId: "test-mail" };
  const event = {
    eventKey: "open:001",
    receipt: "provider:receipt",
    observedAt: new Date().toISOString(),
    evidenceRef: "evidence:001",
  };
  const verifier = {
    authorize: async () => true,
    verify: async (req: Request) => {
      if (req.headers.get("x-signature") !== "valid") {
        throw new Error("invalid signature");
      }
      return event;
    },
  };
  const first = await recordVerifiedContactMailOpen(request(), scope, verifier);
  expect(await recordVerifiedContactMailOpen(request(), scope, verifier)).toEqual(first);
  await expect(
    recordVerifiedContactMailOpen(request(), scope, { ...verifier, authorize: async () => false }),
  ).rejects.toThrow();
  await expect(
    recordVerifiedContactMailOpen(new Request("https://host.example.test"), scope, verifier),
  ).rejects.toThrow();
  await expect(
    recordVerifiedContactMailOpen(request(), { ...scope, siteId: "site-b" }, verifier),
  ).rejects.toThrow();
  await expect(
    recordVerifiedContactMailOpen(request(), scope, {
      ...verifier,
      verify: async () => ({ ...event, evidenceRef: "changed" }),
    }),
  ).rejects.toThrow();
  const list = await fixture.call("tancrmListContactMail", { contactId: person.id }, staff);
  expect((await list.json()).result.items[0]).toMatchObject({
    id: mailId,
    state: "accepted",
    openObservations: 1,
    lastObservedAt: event.observedAt,
  });
});
it("rejects unknown receipts, future observations and unverified transport scopes", async () => {
  const request = new Request("https://host.example.test/mail/open", { method: "POST" });
  const scope = { siteId: "site-a", transportId: "test-mail" };
  const event = {
    eventKey: "open:unknown",
    receipt: "unknown:receipt",
    observedAt: new Date(Date.now() + 60_000).toISOString(),
    evidenceRef: "evidence:unknown",
  };
  await expect(
    recordVerifiedContactMailOpen(request, scope, { authorize: () => true, verify: () => event }),
  ).rejects.toThrow();
  await expect(
    recordVerifiedContactMailOpen(request, scope, {
      authorize: () => {
        throw new Error("revoked");
      },
      verify: () => event,
    }),
  ).rejects.toThrow();
});

import { expect, it } from "vite-plus/test";
import { defaultEventMailTemplate, renderEventMail } from "../src/event-mail-renderer.ts";

it("renders only the selected event and recipient context", () => {
  const template = {
    subject: "Hello {{contact.name}}",
    body: "Your invoice {{invoice.number}} is ready.",
  };
  expect(
    renderEventMail("invoice-sent", template, { "contact.name": "Ada", "invoice.number": "INV-1" }),
  ).toEqual({
    subject: "Hello Ada",
    body: "Your invoice INV-1 is ready.",
  });
  expect(
    renderEventMail("invoice-sent", template, { "contact.name": "Ben", "invoice.number": "INV-2" }),
  ).toEqual({
    subject: "Hello Ben",
    body: "Your invoice INV-2 is ready.",
  });
  expect(() =>
    renderEventMail("quote-sent", template, { "contact.name": "Ada", "invoice.number": "INV-1" }),
  ).toThrow();
});
it("rejects missing, unknown, malformed and nested placeholders and header injection", () => {
  const event = "contact-message";
  const context = { "contact.name": "Ada", "message.content": "Hello" };
  expect(() =>
    renderEventMail(event, { subject: "{{unknown}}", body: "{{message.content}}" }, context),
  ).toThrow();
  expect(() =>
    renderEventMail(
      event,
      { subject: "{{contact.name}}", body: "{{message.content}}" },
      { "contact.name": "Ada" },
    ),
  ).toThrow();
  expect(() =>
    renderEventMail(event, { subject: "{{contact.name", body: "{{message.content}}" }, context),
  ).toThrow();
  expect(() =>
    renderEventMail(
      event,
      { subject: "{{contact.name}}", body: "{{message.content}}" },
      { ...context, "contact.name": "{{message.content}}" },
    ),
  ).toThrow();
  expect(() =>
    renderEventMail(
      event,
      { subject: "{{contact.name}}", body: "{{message.content}}" },
      { ...context, "contact.name": "Ada\nBcc: other" },
    ),
  ).toThrow();
});
it("supplies deterministic defaults for every supported event", () => {
  const first = defaultEventMailTemplate("task-reminder");
  expect(defaultEventMailTemplate("task-reminder")).toEqual(first);
  expect(first.body).toContain("{{task.title}}");
});

import { afterAll, beforeAll } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { setupIncomingReviewFixture } from "./fixtures/incoming-review.ts";
import { processContactMail } from "../src/server.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingReviewFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingReviewFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
const staff = { userId: "template-staff", cmsRole: "test_both" };
async function call(name: string, input: object, options = staff) {
  const response = await fixture.call("tancrm" + name, input, options);
  return { status: response.status, body: await response.json() };
}
it("keeps versioned templates private, site scoped and safe to save again", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const initial = await call("ListEventMailTemplates", {});
  expect(initial.status).toBe(200);
  const contact = initial.body.result.items.find(
    (item: { event: string }) => item.event === "contact-message",
  );
  expect(contact.revision).toBe(0);
  const input = {
    event: "contact-message",
    revision: 0,
    template: { subject: "Update for {{contact.name}}", body: "{{message.content}}" },
  };
  const saved = await call("SaveEventMailTemplate", input);
  expect(saved.status).toBe(200);
  expect(saved.body.result.revision).toBe(1);
  expect((await call("SaveEventMailTemplate", input)).body.result.revision).toBe(1);
  expect(
    (
      await call("SaveEventMailTemplate", {
        ...input,
        template: { subject: "Other", body: "Other {{message.content}}" },
      })
    ).status,
  ).toBe(409);
  expect(
    (await call("PreviewEventMailTemplate", { event: "invoice-sent", template: input.template }))
      .status,
  ).toBe(400);
  const preview = await call("PreviewEventMailTemplate", {
    event: input.event,
    template: input.template,
  });
  expect(preview.body.result.subject).toBe("Update for Example contact");
  const otherSite = await fixture.call(
    "tancrmListEventMailTemplates",
    {},
    { ...staff, siteId: "site-b" },
  );
  expect(
    (await otherSite.json()).result.items.find(
      (item: { event: string }) => item.event === "contact-message",
    ).revision,
  ).toBe(0);
  fixture.setGrants(staff.userId, ["read"]);
  expect((await call("SaveEventMailTemplate", input)).status).toBe(403);
  fixture.setGrants(staff.userId, ["write"]);
  expect((await call("ListEventMailTemplates", {})).status).toBe(403);
  fixture.setGrants(staff.userId, ["read", "write"]);
});
it("queues a server-rendered snapshot and replays it after a template edit", async () => {
  fixture.setGrants(staff.userId, ["read", "write"]);
  const person = await saveContact(
    { name: "Template Ada", email: crypto.randomUUID() + "@example.test", status: "lead" },
    "fixture",
    undefined,
    "site-a",
  );
  const input = {
    contactId: person.id,
    contactRevision: person.revision,
    requestKey: crypto.randomUUID(),
    kind: "transactional",
    purpose: "service-update",
    templateRevision: 1,
    content: "First message",
  };
  const queued = await call("ScheduleTemplatedContactMail", input);
  expect(queued.status).toBe(200);
  expect(queued.body.result.subject).toBe("Update for Template Ada");
  await call("SaveEventMailTemplate", {
    event: "contact-message",
    revision: 1,
    template: { subject: "Changed", body: "Changed {{message.content}}" },
  });
  const replay = await call("ScheduleTemplatedContactMail", input);
  expect(replay.body.result.id).toBe(queued.body.result.id);
  expect(
    (await call("ScheduleTemplatedContactMail", { ...input, content: "Different" })).status,
  ).toBe(409);
  const sent: { subject: string; body: string }[] = [];
  await processContactMail({
    siteId: "site-a",
    transportId: "test-mail",
    authorizeSender: async () => true,
    provider: {
      lookup: async () => ({ state: "absent" }),
      send: async ({ subject, body }) => {
        sent.push({ subject, body });
        return { state: "accepted", receipt: "test:receipt" };
      },
    },
  });
  expect(sent).toEqual([{ subject: "Update for Template Ada", body: "First message" }]);
});

it("keeps staff-authored message content out of the subject and in the body", () => {
  const context = { "contact.name": "Ada", "message.content": "Private" };
  expect(() =>
    renderEventMail("contact-message", { subject: "Hello", body: "Dropped content" }, context),
  ).toThrow();
  expect(() =>
    renderEventMail(
      "contact-message",
      { subject: "{{message.content}}", body: "{{message.content}}" },
      context,
    ),
  ).toThrow();
});

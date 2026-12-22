import { saveCompany, listCompanyBusinessActivity } from "../src/companies.ts";
import { saveWorkTask, completeWorkTask } from "../src/work-tasks.ts";
import { getFeatureControls, updateFeatureControls } from "../src/feature-controls.ts";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getStorage } from "@tanstack/cms-core/server";
import { appendBusinessActivity, businessActivityCollection } from "../src/business-activity.ts";
import { saveContact } from "../src/contacts.ts";
import { getContactTimeline } from "../src/contact-timeline.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("records contact creation and status changes in the private timeline", async () => {
  const contact = await saveContact(
    { name: "Business event", email: "business-event@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  await saveContact(
    { name: contact.name, email: contact.email, status: "customer" },
    "staff",
    { id: contact.id, revision: contact.revision },
    "site-a",
  );
  const timeline = await getContactTimeline("site-a", { contactId: contact.id });
  expect(
    timeline.items
      .filter((i) => i.kind === "business")
      .map((i) => i.eventType)
      .sort(),
  ).toEqual(["contact-created", "contact-status-changed"]);
  await expect(getContactTimeline("site-b", { contactId: contact.id })).rejects.toThrow();
});

it("deduplicates exact event replays and rejects conflicting payloads", async () => {
  const storage = await getStorage();
  const sourceId = crypto.randomUUID();
  const event = {
    siteId: "site-a",
    target: { type: "contact" as const, id: crypto.randomUUID() },
    type: "contact-created" as const,
    sourceId,
    revision: 1,
    actor: "staff",
    occurredAt: "2026-12-21T00:00:00.000Z",
  };
  async function append(input: typeof event) {
    return storage.transaction(async (tx) => {
      await tx.lockCollection!(businessActivityCollection.name);
      return appendBusinessActivity(tx, input);
    });
  }
  expect(await append(event)).toBe(await append(event));
  await expect(append({ ...event, actor: "other" })).rejects.toThrow();
  expect(await append({ ...event, siteId: "site-b" })).not.toBe(await append(event));
});

it("records task events once and exposes company activity only within its site", async () => {
  const controls = await getFeatureControls("site-a");
  await updateFeatureControls("site-a", "staff", {
    key: "b2bmode",
    enabled: true,
    revision: controls.revision,
  });
  const company = await saveCompany("site-a", "staff", { name: "Activity company" });
  const input = {
    taskKey: crypto.randomUUID(),
    target: { type: "company" as const, id: company.id },
    title: "Private task",
    description: "",
    startsAt: "2026-12-21T10:00:00.000Z",
    endsAt: "2026-12-21T11:00:00.000Z",
    timeZone: "UTC",
    assigneeRef: null,
  };
  const task = await saveWorkTask("site-a", "staff", input, async () => undefined);
  await saveWorkTask("site-a", "staff", input, async () => undefined);
  await completeWorkTask("site-a", "staff", { id: task.id, revision: task.revision });
  const history = await listCompanyBusinessActivity("site-a", company.id);
  expect(history.items.map((entry) => entry.type).sort()).toEqual([
    "company-created",
    "task-completed",
    "task-created",
  ]);
  expect(JSON.stringify(history)).not.toContain("Private task");
  await expect(listCompanyBusinessActivity("site-b", company.id)).rejects.toThrow();
});

it("rolls back a contact status change when its activity conflicts", async () => {
  const contact = await saveContact(
    { name: "Rollback event", email: "rollback-event@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const storage = await getStorage();
  await storage.transaction(async (tx) => {
    await tx.lockCollection!(businessActivityCollection.name);
    await appendBusinessActivity(tx, {
      siteId: "site-a",
      target: { type: "contact", id: contact.id },
      type: "contact-status-changed",
      sourceId: contact.id,
      revision: contact.revision + 1,
      actor: "other",
      occurredAt: "2026-12-21T00:00:00.000Z",
    });
  });
  await expect(
    saveContact(
      { name: contact.name, email: contact.email, status: "customer" },
      "staff",
      { id: contact.id, revision: contact.revision },
      "site-a",
    ),
  ).rejects.toThrow();
  const current = await storage.getDocument("tancrm_contact", contact.id);
  expect(current?.doc).toMatchObject({ status: "lead", _revision: contact.revision });
});

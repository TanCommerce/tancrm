import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { saveCompany } from "../src/companies.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { exportPublicCmsContent } from "../src/public-transfer.ts";
import { completeWorkTask, listWorkTasks, saveWorkTask } from "../src/work-tasks.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
let personA: string;
let personB: string;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
  personA = (await saveContact({ name: "Task A", email: "task-a@example.test" }, "staff", undefined, "site-a")).id;
  personB = (await saveContact({ name: "Task B", email: "task-b@example.test" }, "staff", undefined, "site-a")).id;
});
afterAll(async () => { await fixture?.cleanup(); });
const from = "2026-11-01T04:00:00.000Z";
const to = "2026-11-02T05:00:00.000Z";
const resolve = async (ref: string) => ref === "staff-a" ? "site-a:staff-a" : undefined;
function task(targetId: string) {
  return { taskKey: crypto.randomUUID(), target: { type: "contact" as const, id: targetId }, title: "Call customer", description: "Discuss renewal", startsAt: "2026-11-01T06:30:00.000Z", endsAt: "2026-11-01T07:00:00.000Z", timeZone: "America/New_York", assigneeRef: "staff-a" };
}

it("schedules, assigns and completes with safe retries and revision guards", async () => {
  const input = task(personA);
  const [first, replay] = await Promise.all([saveWorkTask("site-a", "staff", input, resolve), saveWorkTask("site-a", "staff", input, resolve)]);
  expect(replay).toEqual(first);
  expect(first).toMatchObject({ title: "Call customer", assigneeId: "site-a:staff-a", state: "open", revision: 1 });
  await expect(saveWorkTask("site-a", "staff", { ...input, title: "Changed" }, resolve)).rejects.toThrow();
  const completed = await completeWorkTask("site-a", "staff", { id: first.id, revision: 1 });
  expect(completed).toMatchObject({ state: "completed", completedBy: "staff", revision: 2 });
  await expect(completeWorkTask("site-a", "other", { id: first.id, revision: 1 })).rejects.toThrow();
  expect((await listWorkTasks("site-a", { from, to, state: "completed" })).items).toContainEqual(completed);
  expect((await listWorkTasks("site-a", { from, to, state: "open" })).items).not.toContainEqual(completed);
  await expect(exportPublicCmsContent(["tancrm_work_task"])).rejects.toThrow();
});

it("enforces target, assignment, site, time and local-day boundaries", async () => {
  const input = task(personB);
  await expect(saveWorkTask("site-b", "staff", input, resolve)).rejects.toThrow();
  await expect(saveWorkTask("site-a", "staff", { ...input, assigneeRef: "outsider" }, resolve)).rejects.toThrow();
  await expect(saveWorkTask("site-a", "staff", { ...input, endsAt: input.startsAt }, resolve)).rejects.toThrow();
  await expect(saveWorkTask("site-a", "staff", { ...input, timeZone: "Not/AZone" }, resolve)).rejects.toThrow();
  const first = await saveWorkTask("site-a", "staff", input, resolve);
  const edited = await saveWorkTask("site-a", "staff", { id: first.id, revision: 1, target: input.target, title: "Updated", description: "", startsAt: input.startsAt, endsAt: input.endsAt, timeZone: input.timeZone, assigneeRef: null }, resolve);
  expect(edited).toMatchObject({ revision: 2, assigneeId: null, title: "Updated" });
  await expect(saveWorkTask("site-a", "staff", { id: first.id, revision: 2, target: { type: "contact", id: personA }, title: "Moved", description: "", startsAt: input.startsAt, endsAt: input.endsAt, timeZone: input.timeZone, assigneeRef: null }, resolve)).rejects.toThrow();
  expect((await listWorkTasks("site-a", { from: input.startsAt, to, state: "all" })).items).toContainEqual(edited);
  expect((await listWorkTasks("site-a", { from, to: input.startsAt, state: "all" })).items).not.toContainEqual(edited);
  expect((await listWorkTasks("site-b", { from, to, state: "all" })).items).toEqual([]);
});

it("gates company tasks and denies revoked staff grants", async () => {
  const company = await saveCompany("site-a", "staff", { name: "Task company", status: "lead" });
  const input = { ...task(personA), target: { type: "company" as const, id: company.id }, assigneeRef: null };
  expect((await saveWorkTask("site-a", "staff", input, resolve)).target).toEqual(input.target);
  await updateFeatureControls("site-a", "staff", { key: "b2bmode", enabled: false, revision: 0 });
  await expect(saveWorkTask("site-a", "staff", { ...input, taskKey: crypto.randomUUID() }, resolve)).rejects.toThrow();
  expect((await listWorkTasks("site-a", { from, to, state: "all" })).items.some((item) => item.target.type === "company")).toBe(false);
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmListWorkTasks", { from, to, state: "all" })).status).toBe(200);
    expect((await fixture.call("tancrmSaveWorkTask", task(personA))).status).toBe(403);
    fixture.grants.delete("read");
    expect((await fixture.call("tancrmListWorkTasks", { from, to, state: "all" })).status).toBe(403);
  } finally { fixture.grants.add("read"); fixture.grants.add("write"); }
});

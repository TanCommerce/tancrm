import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { getStorage } from "@tanstack/cms-core/server";
import { deleteContact } from "../src/contact-deletion.ts";
import { previewContactMerge, confirmContactMerge } from "../src/contact-merging.ts";
import { getContact, saveContact } from "../src/contacts.ts";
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
  personA = (
    await saveContact(
      { name: "Task A", email: "task-a@example.test" },
      "staff",
      undefined,
      "site-a",
    )
  ).id;
  personB = (
    await saveContact(
      { name: "Task B", email: "task-b@example.test" },
      "staff",
      undefined,
      "site-a",
    )
  ).id;
});
afterAll(async () => {
  await fixture?.cleanup();
});
const from = "2026-11-01T04:00:00.000Z";
const to = "2026-11-02T05:00:00.000Z";
const resolve = async (ref: string) => (ref === "staff-a" ? "site-a:staff-a" : undefined);
function task(targetId: string) {
  return {
    taskKey: crypto.randomUUID(),
    target: { type: "contact" as const, id: targetId },
    title: "Call customer",
    description: "Discuss renewal",
    startsAt: "2026-11-01T06:30:00.000Z",
    endsAt: "2026-11-01T07:00:00.000Z",
    timeZone: "America/New_York",
    assigneeRef: "staff-a",
  };
}

it("schedules, assigns and completes with safe retries and revision guards", async () => {
  const input = task(personA);
  const [first, replay] = await Promise.all([
    saveWorkTask("site-a", "staff", input, resolve),
    saveWorkTask("site-a", "staff", input, resolve),
  ]);
  expect(replay).toEqual(first);
  expect(first).toMatchObject({
    title: "Call customer",
    assigneeId: "site-a:staff-a",
    state: "open",
    revision: 1,
  });
  await expect(
    saveWorkTask("site-a", "staff", { ...input, title: "Changed" }, resolve),
  ).rejects.toThrow();
  const completed = await completeWorkTask("site-a", "staff", { id: first.id, revision: 1 });
  expect(completed).toMatchObject({ state: "completed", completedBy: "staff", revision: 2 });
  await expect(
    completeWorkTask("site-a", "other", { id: first.id, revision: 1 }),
  ).rejects.toThrow();
  expect((await listWorkTasks("site-a", { from, to, state: "completed" })).items).toContainEqual(
    completed,
  );
  expect((await listWorkTasks("site-a", { from, to, state: "open" })).items).not.toContainEqual(
    completed,
  );
  await expect(exportPublicCmsContent(["tancrm_work_task"])).rejects.toThrow();
});

it("enforces target, assignment, site, time and local-day boundaries", async () => {
  const input = task(personB);
  await expect(saveWorkTask("site-b", "staff", input, resolve)).rejects.toThrow();
  await expect(
    saveWorkTask("site-a", "staff", { ...input, assigneeRef: "outsider" }, resolve),
  ).rejects.toThrow();
  await expect(
    saveWorkTask("site-a", "staff", { ...input, endsAt: input.startsAt }, resolve),
  ).rejects.toThrow();
  await expect(
    saveWorkTask("site-a", "staff", { ...input, timeZone: "Not/AZone" }, resolve),
  ).rejects.toThrow();
  const first = await saveWorkTask("site-a", "staff", input, resolve);
  const edited = await saveWorkTask(
    "site-a",
    "staff",
    {
      id: first.id,
      revision: 1,
      target: input.target,
      title: "Updated",
      description: "",
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      timeZone: input.timeZone,
      assigneeRef: null,
    },
    resolve,
  );
  expect(edited).toMatchObject({ revision: 2, assigneeId: null, title: "Updated" });
  await expect(
    saveWorkTask(
      "site-a",
      "staff",
      {
        id: first.id,
        revision: 2,
        target: { type: "contact", id: personA },
        title: "Moved",
        description: "",
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        timeZone: input.timeZone,
        assigneeRef: null,
      },
      resolve,
    ),
  ).rejects.toThrow();
  expect(
    (await listWorkTasks("site-a", { from: input.startsAt, to, state: "all" })).items,
  ).toContainEqual(edited);
  expect(
    (await listWorkTasks("site-a", { from, to: input.startsAt, state: "all" })).items,
  ).not.toContainEqual(edited);
  expect((await listWorkTasks("site-b", { from, to, state: "all" })).items).toEqual([]);
});

it("gates company tasks and denies revoked staff grants", async () => {
  const company = await saveCompany("site-a", "staff", { name: "Task company", status: "lead" });
  const input = {
    ...task(personA),
    target: { type: "company" as const, id: company.id },
    assigneeRef: null,
  };
  expect((await saveWorkTask("site-a", "staff", input, resolve)).target).toEqual(input.target);
  await updateFeatureControls("site-a", "staff", { key: "b2bmode", enabled: false, revision: 0 });
  await expect(
    saveWorkTask("site-a", "staff", { ...input, taskKey: crypto.randomUUID() }, resolve),
  ).rejects.toThrow();
  expect(
    (await listWorkTasks("site-a", { from, to, state: "all" })).items.some(
      (item) => item.target.type === "company",
    ),
  ).toBe(false);
  fixture.grants.delete("write");
  try {
    expect((await fixture.call("tancrmListWorkTasks", { from, to, state: "all" })).status).toBe(
      200,
    );
    expect((await fixture.call("tancrmSaveWorkTask", task(personA))).status).toBe(403);
    fixture.grants.delete("read");
    expect((await fixture.call("tancrmListWorkTasks", { from, to, state: "all" })).status).toBe(
      403,
    );
  } finally {
    fixture.grants.add("read");
    fixture.grants.add("write");
  }
});

it("follows merged contacts without rewriting task provenance and hides deleted targets", async () => {
  const a = await saveContact(
    { name: "Task primary", email: "task-primary@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const b = await saveContact(
    { name: "Task source", email: "task-source@example.test" },
    "staff",
    undefined,
    "site-a",
  );
  const saved = await saveWorkTask("site-a", "staff", task(b.id), resolve);
  const preview = await previewContactMerge("site-a", { primaryId: a.id, secondaryId: b.id });
  await confirmContactMerge("site-a", "staff", {
    primaryId: a.id,
    secondaryId: b.id,
    primaryRevision: preview.primaryRevision,
    secondaryRevision: preview.secondaryRevision,
    previewHash: preview.previewHash,
  });
  const page = await listWorkTasks("site-a", { from, to, target: { type: "contact", id: a.id } });
  expect(page.items).toContainEqual({ ...saved, currentTarget: { type: "contact", id: a.id } });
  expect((await completeWorkTask("site-a", "staff", { id: saved.id, revision: 1 })).target.id).toBe(
    b.id,
  );
  const primary = await getContact(a.id, "site-a");
  await deleteContact("site-a", "staff", { id: a.id, revision: primary.revision });
  expect(
    (await listWorkTasks("site-a", { from, to })).items.some((item) => item.id === saved.id),
  ).toBe(false);
});

it("rolls back the task if its audit revision cannot be stored", async () => {
  const input = task(personA);
  const storage = await getStorage();
  const transaction = storage.transaction.bind(storage);
  const mock = vi.spyOn(storage, "transaction").mockImplementation(async (fn) =>
    transaction(async (tx) => {
      const fault = vi.spyOn(tx, "insertRevision").mockRejectedValueOnce(new Error("Audit failed"));
      try {
        return await fn(tx);
      } finally {
        fault.mockRestore();
      }
    }),
  );
  try {
    await expect(saveWorkTask("site-a", "staff", input, resolve)).rejects.toThrow("Audit failed");
  } finally {
    mock.mockRestore();
  }
  expect((await saveWorkTask("site-a", "staff", input, resolve)).revision).toBe(1);
});

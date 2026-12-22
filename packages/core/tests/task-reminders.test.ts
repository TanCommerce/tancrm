import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { saveWorkTask, completeWorkTask } from "../src/work-tasks.ts";
import { scheduleTaskReminder, listTaskReminders, processDueTaskReminders } from "../src/task-reminders.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
let person: string;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
  person = (await saveContact({ name: "Reminder person", email: "reminder@example.test" }, "staff", undefined, "site-a")).id;
});
afterAll(async () => { await fixture?.cleanup(); });
const due = "2026-11-01T06:00:00.000Z";
const now = "2026-11-01T06:10:00.000Z";
async function createTask() {
  return saveWorkTask("site-a", "staff", { taskKey: crypto.randomUUID(), target: { type: "contact", id: person }, title: "Private reminder", description: "", startsAt: "2026-11-01T06:30:00.000Z", endsAt: "2026-11-01T07:00:00.000Z", timeZone: "America/New_York", assigneeRef: "staff-a" }, async () => "site-a:staff-a");
}
function provider() {
  const receipts = new Map<string, string>();
  let sends = 0;
  let interrupt = false;
  let unknown = false;
  let authorized = true;
  let failure: "retry" | "permanent" | undefined;
  return { receipts, get sends() { return sends; }, set interrupt(v: boolean) { interrupt = v; }, set unknown(v: boolean) { unknown = v; }, set authorized(v: boolean) { authorized = v; }, set failure(v: "retry" | "permanent" | undefined) { failure = v; },
    async authorizeRecipient() { return authorized; },
    async lookup({ effectKey }: { effectKey: string }) { if (unknown) return { state: "unknown" as const }; const receipt = receipts.get(effectKey); return receipt ? { state: "accepted" as const, receipt } : { state: "absent" as const }; },
    async send({ effectKey }: { effectKey: string }) { sends++; if (failure) return { state: "failed" as const, retryable: failure === "retry" }; const receipt = "receipt-" + sends; receipts.set(effectKey, receipt); if (interrupt) { interrupt = false; throw new Error("Connection lost"); } return { state: "accepted" as const, receipt }; },
  };
}
async function schedule() {
  const task = await createTask();
  const input = { taskId: task.id, taskRevision: task.revision, dueAt: due };
  const reminder = await scheduleTaskReminder("site-a", "staff", input);
  return { task, input, reminder };
}

it("schedules once and reconciles an interrupted acceptance across restart", async () => {
  const { task, input, reminder } = await schedule();
  expect(await scheduleTaskReminder("site-a", "staff", input)).toEqual(reminder);
  await expect(scheduleTaskReminder("site-a", "staff", { ...input, dueAt: "2026-11-01T06:01:00.000Z" })).rejects.toThrow();
  const adapter = provider(); adapter.interrupt = true;
  await processDueTaskReminders({ siteId: "site-a", now, provider: adapter });
  expect(adapter.sends).toBe(1);
  await fixture.restart();
  await Promise.all([processDueTaskReminders({ siteId: "site-a", now, provider: adapter }), processDueTaskReminders({ siteId: "site-a", now, provider: adapter })]);
  expect(adapter.sends).toBe(1);
  expect((await listTaskReminders("site-a", task.id)).items).toMatchObject([{ state: "accepted" }]);
  await expect(listTaskReminders("site-b", task.id)).rejects.toThrow();
});

it("skips completed or revoked recipients and holds unknown lookups", async () => {
  const first = await schedule();
  await completeWorkTask("site-a", "staff", { id: first.task.id, revision: 1 });
  const adapter = provider();
  await processDueTaskReminders({ siteId: "site-a", now, provider: adapter });
  expect(adapter.sends).toBe(0);
  expect((await listTaskReminders("site-a", first.task.id)).items).toMatchObject([{ state: "skipped" }]);
  const second = await schedule(); adapter.authorized = false;
  await processDueTaskReminders({ siteId: "site-a", now, provider: adapter });
  expect((await listTaskReminders("site-a", second.task.id)).items).toMatchObject([{ state: "skipped" }]);
  const third = await schedule(); adapter.authorized = true; adapter.unknown = true;
  await processDueTaskReminders({ siteId: "site-a", now, provider: adapter });
  expect(adapter.sends).toBe(0);
  expect((await listTaskReminders("site-a", third.task.id)).items).toMatchObject([{ state: "uncertain" }]);
  adapter.unknown = false;
  await processDueTaskReminders({ siteId: "site-a", now, provider: adapter });
  expect(adapter.sends).toBe(1);
});

it("retries known failures and retains permanent failure without sending early", async () => {
  const { task } = await schedule();
  const adapter = provider(); adapter.failure = "retry";
  await processDueTaskReminders({ siteId: "site-a", now: "2026-11-01T05:59:00.000Z", provider: adapter });
  expect(adapter.sends).toBe(0);
  await processDueTaskReminders({ siteId: "site-a", now, provider: adapter });
  expect((await listTaskReminders("site-a", task.id)).items).toMatchObject([{ state: "retry" }]);
  adapter.failure = "permanent";
  await processDueTaskReminders({ siteId: "site-a", now, provider: adapter });
  await processDueTaskReminders({ siteId: "site-a", now, provider: adapter });
  expect((await listTaskReminders("site-a", task.id)).items).toMatchObject([{ state: "failed" }]);
  expect(adapter.sends).toBe(2);
});

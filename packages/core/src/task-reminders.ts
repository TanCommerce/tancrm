import { assertFeatureEnabled } from "./feature-controls.ts";
import { CmsError } from "@tanstack/cms-core";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { opaqueReferenceSchema } from "./incoming-model.ts";
import {
  reminderDocument,
  reminderScheduleInput,
  taskReminderCollection,
} from "./task-reminder-model.ts";
import { getWorkTaskForUpdate, withWorkTaskTransaction } from "./work-tasks.ts";

const collection = taskReminderCollection.name;
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const transaction = <T>(fn: (tx: StorageOps) => Promise<T>) =>
  withWorkTaskTransaction(fn, [collection]);
const effectKey = (id: string) => "tancrm:task-reminder:" + id;
export type TaskReminderProvider = {
  /** Check the current staff identity and access to the task target. */
  authorizeRecipient(input: {
    siteId: string;
    assigneeId: string;
    target: { type: "contact" | "company"; id: string };
    signal: AbortSignal;
  }): Promise<boolean>;
  /** Authoritative, durable lookup. Absent means safe to submit the same key. */
  lookup(input: {
    siteId: string;
    effectKey: string;
    signal: AbortSignal;
  }): Promise<
    { state: "absent" | "unknown" } | { state: "accepted" | "delivered"; receipt: string }
  >;
  /** Must durably deduplicate by effectKey and honor the abort signal. */
  send(input: {
    siteId: string;
    effectKey: string;
    assigneeId: string;
    taskId: string;
    title: string;
    startsAt: string;
    timeZone: string;
    signal: AbortSignal;
  }): Promise<
    { state: "accepted" | "delivered"; receipt: string } | { state: "failed"; retryable: boolean }
  >;
};
function view(id: string, doc: z.output<typeof reminderDocument>) {
  return {
    id,
    taskId: doc.taskId,
    taskRevision: doc.taskRevision,
    dueAt: doc.dueAt,
    state: doc.state,
    attempts: doc.attempts,
    ...(doc.reason ? { reason: doc.reason } : null),
  };
}
async function persist(tx: StorageOps, id: string, doc: z.output<typeof reminderDocument>) {
  await tx.putDocument(
    { collection, id, doc: z.record(z.string(), z.json()).parse(doc), updatedAt: doc.updatedAt },
    index(id),
  );
}
async function rows(tx: StorageOps, siteId: string, taskId?: string) {
  const items: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [
        { field: "siteId", value: siteId, scalar: true },
        ...(taskId ? [{ field: "taskId", value: taskId, scalar: true } as const] : []),
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    items.push(...page.items);
    if (page.items.length < 1000) {
      return items;
    }
  }
}
export async function scheduleTaskReminder(siteId: string, actor: string, input: unknown) {
  const data = reminderScheduleInput.parse(input);
  z.string().min(1).max(128).parse(actor);
  const dueAt = new Date(data.dueAt).toISOString();
  return transaction(async (tx) => {
    const { task } = await getWorkTaskForUpdate(tx, siteId, data.taskId);
    if (
      task._revision !== data.taskRevision ||
      task.state !== "open" ||
      !task.assigneeId ||
      Date.parse(dueAt) >= Date.parse(task.endsAt)
    ) {
      throw new CmsError("An open assigned task at the current revision is required.", "CONFLICT");
    }
    const existing = (await rows(tx, siteId, data.taskId)).filter(
      (r) => r.doc.taskRevision === data.taskRevision,
    );
    if (existing.length > 1) {
      throw new CmsError("Reminder history needs review.", "CONFLICT");
    }
    if (existing[0]) {
      const doc = reminderDocument.parse(existing[0].doc);
      if (doc.dueAt !== dueAt || doc.createdBy !== actor) {
        throw new CmsError("A reminder is already scheduled for this revision.", "CONFLICT");
      }
      return view(existing[0].id, doc);
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const doc = reminderDocument.parse({
      siteId,
      taskId: data.taskId,
      taskRevision: data.taskRevision,
      assigneeId: task.assigneeId,
      dueAt,
      state: "pending",
      attempts: 0,
      createdBy: actor,
      createdAt: now,
      updatedAt: now,
    });
    await persist(tx, id, doc);
    return view(id, doc);
  });
}
export async function listTaskReminders(siteId: string, taskId: string) {
  z.uuid().parse(taskId);
  return transaction(async (tx) => {
    await getWorkTaskForUpdate(tx, siteId, taskId);
    return {
      items: (await rows(tx, siteId, taskId)).map((r) => view(r.id, reminderDocument.parse(r.doc))),
    };
  });
}
const ready = new Set(["pending", "processing", "retry", "uncertain"]);
const signal = () => AbortSignal.timeout(10_000);
const lookupResult = z.discriminatedUnion("state", [
  z.object({ state: z.enum(["absent", "unknown"]) }),
  z.object({ state: z.enum(["accepted", "delivered"]), receipt: opaqueReferenceSchema(128) }),
]);
const sendResult = z.discriminatedUnion("state", [
  z.object({ state: z.enum(["accepted", "delivered"]), receipt: opaqueReferenceSchema(128) }),
  z.object({ state: z.literal("failed"), retryable: z.boolean() }),
]);
function eligible(doc: z.output<typeof reminderDocument>, now: string) {
  return (
    ready.has(doc.state) &&
    Date.parse(doc.dueAt) <= Date.parse(now) &&
    (!doc.nextAttemptAt || Date.parse(doc.nextAttemptAt) <= Date.parse(now))
  );
}
async function claim(siteId: string, id: string, now: string) {
  return transaction(async (tx) => {
    await assertFeatureEnabled(siteId, "cal", tx);
    const row = await tx.getDocument(collection, id);
    if (!row || row.doc.siteId !== siteId) {
      return false;
    }
    const doc = reminderDocument.parse(row.doc);
    if (!eligible(doc, now)) {
      return false;
    }
    const { nextAttemptAt: _next, ...rest } = doc;
    await persist(tx, id, {
      ...rest,
      state: "processing",
      attempts: doc.attempts + 1,
      updatedAt: now,
    });
    return true;
  });
}
async function providerResult<T>(call: () => Promise<unknown>, schema: z.ZodType<T>) {
  try {
    return schema.parse(await call());
  } catch {
    return undefined;
  }
}
async function dispatch(siteId: string, id: string, now: string, provider: TaskReminderProvider) {
  return transaction(async (tx) => {
    await assertFeatureEnabled(siteId, "cal", tx);
    const row = await tx.getDocument(collection, id);
    if (!row || row.doc.siteId !== siteId) {
      return;
    }
    const doc = reminderDocument.parse(row.doc);
    if (doc.state !== "processing") {
      return;
    }
    const found = await providerResult(
      () => provider.lookup({ siteId, effectKey: effectKey(id), signal: signal() }),
      lookupResult,
    );
    let outcome: Partial<typeof doc>;
    if (found?.state === "accepted" || found?.state === "delivered") {
      outcome = { state: found.state, receipt: found.receipt };
    } else if (!found || found.state === "unknown") {
      outcome = { state: "uncertain", reason: "provider-unknown" };
    } else {
      let current: Awaited<ReturnType<typeof getWorkTaskForUpdate>> | undefined;
      try {
        current = await getWorkTaskForUpdate(tx, siteId, doc.taskId);
      } catch (error) {
        if (!(error instanceof CmsError) || !["NOT_FOUND", "FORBIDDEN"].includes(error.code)) {
          throw error;
        }
      }
      if (
        !current ||
        current.task.state !== "open" ||
        current.task._revision !== doc.taskRevision ||
        current.task.assigneeId !== doc.assigneeId ||
        Date.parse(now) >= Date.parse(current.task.endsAt)
      ) {
        outcome = { state: "skipped", reason: "task-changed" };
      } else {
        const authorized = await providerResult(
          () =>
            provider.authorizeRecipient({
              siteId,
              assigneeId: doc.assigneeId,
              target: current.currentTarget,
              signal: signal(),
            }),
          z.boolean(),
        );
        if (authorized === undefined) {
          outcome = { state: "uncertain", reason: "provider-unknown" };
        } else if (!authorized) {
          outcome = { state: "skipped", reason: "recipient-unavailable" };
        } else {
          const task = current.task;
          const sent = await providerResult(
            () =>
              provider.send({
                siteId,
                effectKey: effectKey(id),
                assigneeId: doc.assigneeId,
                taskId: doc.taskId,
                title: task.title,
                startsAt: task.startsAt,
                timeZone: task.timeZone,
                signal: signal(),
              }),
            sendResult,
          );
          outcome = !sent
            ? { state: "uncertain", reason: "provider-unknown" }
            : sent.state === "failed"
              ? {
                  state: sent.retryable ? "retry" : "failed",
                  reason: sent.retryable ? "provider-retry" : "provider-rejected",
                }
              : { state: sent.state, receipt: sent.receipt };
        }
      }
    }
    const { reason: _reason, ...rest } = doc;
    await persist(tx, id, {
      ...rest,
      ...outcome,
      ...(["retry", "uncertain"].includes(outcome.state ?? "")
        ? { nextAttemptAt: new Date(Date.parse(now) + 60_000).toISOString() }
        : null),
      updatedAt: now,
    });
  });
}
/** Run from a trusted host scheduler. Provider calls are bounded and serialized with task writes. */
export async function processDueTaskReminders(input: {
  siteId: string;
  now?: string;
  limit?: number;
  provider: TaskReminderProvider;
}) {
  const siteId = z.string().min(1).max(255).parse(input.siteId);
  const now = z.iso.datetime({ offset: true }).parse(input.now ?? new Date().toISOString());
  const limit = z
    .int()
    .min(1)
    .max(100)
    .parse(input.limit ?? 50);
  const ids = await transaction(async (tx) => {
    await assertFeatureEnabled(siteId, "cal", tx);
    return (await rows(tx, siteId))
      .map((r) => ({ id: r.id, doc: reminderDocument.parse(r.doc) }))
      .filter((r) => eligible(r.doc, now))
      .sort((a, b) => Date.parse(a.doc.dueAt) - Date.parse(b.doc.dueAt) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((r) => r.id);
  });
  for (const id of ids) {
    if (await claim(siteId, id, now)) {
      await dispatch(siteId, id, input.now ? now : new Date().toISOString(), input.provider);
    }
  }
  return { considered: ids.length };
}
/** Recheck an accepted receipt without ever resending it. */
export async function reconcileTaskReminderDelivery(input: {
  siteId: string;
  id: string;
  provider: TaskReminderProvider;
}) {
  z.uuid().parse(input.id);
  return transaction(async (tx) => {
    await assertFeatureEnabled(input.siteId, "cal", tx);
    const row = await tx.getDocument(collection, input.id);
    if (!row || row.doc.siteId !== input.siteId) {
      throw new CmsError("Reminder not found.", "NOT_FOUND");
    }
    const doc = reminderDocument.parse(row.doc);
    if (doc.state !== "accepted") {
      return view(row.id, doc);
    }
    const found = lookupResult.parse(
      await input.provider.lookup({
        siteId: input.siteId,
        effectKey: effectKey(row.id),
        signal: signal(),
      }),
    );
    if (found.state === "delivered" && found.receipt === doc.receipt) {
      const updated = { ...doc, state: "delivered" as const, updatedAt: new Date().toISOString() };
      await persist(tx, row.id, updated);
      return view(row.id, updated);
    }
    return view(row.id, doc);
  });
}

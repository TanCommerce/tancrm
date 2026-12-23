import { appendBusinessActivity, businessActivityCollection } from "./business-activity.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { companyCollection } from "./company-model.ts";
import { contactMergeCollection } from "./contact-merge-model.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { assertFeatureEnabled, getFeatureControls } from "./feature-controls.ts";
import { opaqueReferenceSchema } from "./incoming-model.ts";
import {
  taskCompleteInput,
  taskListInput,
  taskSaveInput,
  taskTarget,
  workTaskCollection,
} from "./work-task-model.ts";

const tasks = workTaskCollection.name;
type Target = z.output<typeof taskTarget>;
type Resolver = (ref: string, target: Target) => Promise<string | undefined>;
const missing = () => new CmsError("Task or target not found.", "NOT_FOUND");
const conflict = () =>
  new CmsError("Task changed. Reload before saving.", "CONFLICT", { reason: "STALE_REVISION" });
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
export async function withWorkTaskTransaction<T>(
  fn: (tx: StorageOps) => Promise<T>,
  extra: Array<string> = [],
) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Tasks require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Task locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      tasks,
      contactCollection.name,
      companyCollection.name,
      contactMergeCollection.name,
      featureControlsCollection.name,
      ...extra,
    ]
      .filter((name, index, all) => all.indexOf(name) === index)
      .sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function targetAvailable(tx: StorageOps, site: string, target: Target, follow: boolean) {
  if (target.type === "company") {
    await assertFeatureEnabled(site, "b2bmode", tx);
  }
  let id = target.id;
  const seen = new Set<string>();
  while (!seen.has(id) && seen.size < 1000) {
    seen.add(id);
    const row = await tx.getDocument(
      target.type === "contact" ? contactCollection.name : companyCollection.name,
      id,
    );
    if (!row || row.doc.siteId !== site) {
      throw missing();
    }
    if (!row.deletedAt && !row.doc.deletedAt) {
      return { ...target, id };
    }
    if (!follow || target.type !== "contact") {
      throw missing();
    }
    const merge = await tx.getDocument(contactMergeCollection.name, id);
    if (!merge || merge.doc.siteId !== site || merge.doc.secondaryId !== id) {
      throw missing();
    }
    id = z.uuid().parse(merge.doc.primaryId);
  }
  throw new CmsError("Task target history needs review.", "CONFLICT");
}
const storedTask = z.object({
  siteId: z.string(),
  target: taskTarget,
  title: z.string(),
  description: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
  timeZone: z.string(),
  assigneeId: z.string().nullable(),
  state: z.enum(["open", "completed"]),
  taskKey: z.uuid(),
  creationHash: z.string(),
  createdBy: z.string(),
  updatedBy: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedBy: z.string().optional(),
  completedAt: z.string().optional(),
  _revision: z.int().positive(),
});
export async function getWorkTaskForUpdate(tx: StorageOps, site: string, id: string) {
  await assertFeatureEnabled(site, "cal", tx);
  z.uuid().parse(id);
  const row = await tx.getDocument(tasks, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  const task = storedTask.parse(row.doc);
  const currentTarget = await targetAvailable(tx, site, task.target, true);
  return { task, currentTarget };
}
function view(id: string, doc: Record<string, unknown>, currentTarget: Target) {
  const {
    target,
    title,
    description,
    startsAt,
    endsAt,
    timeZone,
    assigneeId,
    state,
    completedBy,
    completedAt,
    _revision,
  } = storedTask.parse(doc);
  return {
    id,
    target,
    currentTarget,
    title,
    description,
    startsAt,
    endsAt,
    timeZone,
    assigneeId,
    state,
    ...(completedBy ? { completedBy } : null),
    ...(completedAt ? { completedAt } : null),
    revision: _revision,
  };
}
async function write(
  tx: StorageOps,
  id: string,
  doc: Record<string, unknown>,
  actor: string,
  revision: number,
  now: string,
) {
  const persisted = z.record(z.string(), z.json()).parse(doc);
  await tx.putDocument({ collection: tasks, id, doc: persisted, updatedAt: now }, index(id));
  await tx.insertRevision({
    id: crypto.randomUUID(),
    collection: tasks,
    docId: id,
    revision,
    doc: persisted,
    actor,
    summary: "Saved CRM task",
    createdAt: now,
  });
}
async function hash(value: unknown) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
export async function saveWorkTask(site: string, actor: string, input: unknown, resolve: Resolver) {
  const data = taskSaveInput.parse(input);
  z.string().min(1).max(128).parse(actor);
  if (Date.parse(data.startsAt) >= Date.parse(data.endsAt)) {
    throw new CmsError("Task must end after it starts.", "BAD_REQUEST");
  }
  const startsAt = new Date(data.startsAt).toISOString();
  const endsAt = new Date(data.endsAt).toISOString();
  const creationHash =
    "taskKey" in data ? await hash({ actor, ...data, startsAt, endsAt }) : undefined;
  return withWorkTaskTransaction(
    async (tx) => {
      await assertFeatureEnabled(site, "cal", tx);
      const currentTarget = await targetAvailable(tx, site, data.target, !("taskKey" in data));
      let id: string;
      let prior: z.output<typeof storedTask> | undefined;
      if ("taskKey" in data) {
        const existing = await tx.queryDocuments({
          collections: [tasks],
          where: [
            { field: "siteId", value: site, scalar: true },
            { field: "taskKey", value: data.taskKey, scalar: true },
          ],
          limit: 2,
        });
        if (existing.items.length > 1) {
          throw conflict();
        }
        if (existing.items[0]) {
          const row = existing.items[0];
          if (storedTask.parse(row.doc).creationHash !== creationHash) {
            throw conflict();
          }
          return view(row.id, row.doc, currentTarget);
        }
        id = crypto.randomUUID();
      } else {
        id = data.id;
        const row = await tx.getDocument(tasks, id);
        if (!row || row.deletedAt || row.doc.siteId !== site) {
          throw missing();
        }
        prior = storedTask.parse(row.doc);
        if (
          prior._revision !== data.revision ||
          prior.state !== "open" ||
          prior.target.type !== data.target.type ||
          prior.target.id !== data.target.id
        ) {
          throw conflict();
        }
      }
      let assigneeId: string | null = prior?.assigneeId ?? null;
      if (data.assigneeRef === null) {
        assigneeId = null;
      }
      if (data.assigneeRef !== null && data.assigneeRef !== undefined) {
        try {
          assigneeId = opaqueReferenceSchema(128).parse(
            await resolve(data.assigneeRef, currentTarget),
          );
        } catch {
          throw new CmsError("Staff assignee is unavailable.", "FORBIDDEN");
        }
      }
      const now = new Date().toISOString();
      const revision = (prior?._revision ?? 0) + 1;
      const doc = {
        ...prior,
        siteId: site,
        target: data.target,
        title: data.title,
        description: data.description,
        startsAt,
        endsAt,
        timeZone: data.timeZone,
        assigneeId,
        state: "open",
        taskKey: prior?.taskKey ?? ("taskKey" in data ? data.taskKey : ""),
        creationHash: prior?.creationHash ?? creationHash,
        createdBy: prior?.createdBy ?? actor,
        createdAt: prior?.createdAt ?? now,
        updatedBy: actor,
        updatedAt: now,
        _revision: revision,
      };
      await write(tx, id, doc, actor, revision, now);
      if (!prior) {
        await appendBusinessActivity(tx, {
          siteId: site,
          target: currentTarget,
          type: "task-created",
          sourceId: id,
          revision,
          actor,
          occurredAt: now,
        });
      }
      return view(id, doc, currentTarget);
    },
    [businessActivityCollection.name],
  );
}
export async function completeWorkTask(site: string, actor: string, input: unknown) {
  const data = taskCompleteInput.parse(input);
  z.string().min(1).max(128).parse(actor);
  return withWorkTaskTransaction(
    async (tx) => {
      await assertFeatureEnabled(site, "cal", tx);
      const row = await tx.getDocument(tasks, data.id);
      if (!row || row.deletedAt || row.doc.siteId !== site) {
        throw missing();
      }
      const task = storedTask.parse(row.doc);
      const currentTarget = await targetAvailable(tx, site, task.target, true);
      if (task._revision !== data.revision || task.state !== "open") {
        throw conflict();
      }
      const now = new Date().toISOString();
      const doc = {
        ...task,
        state: "completed",
        completedBy: actor,
        completedAt: now,
        updatedBy: actor,
        updatedAt: now,
        _revision: task._revision + 1,
      };
      await write(tx, data.id, doc, actor, doc._revision, now);
      await appendBusinessActivity(tx, {
        siteId: site,
        target: currentTarget,
        type: "task-completed",
        sourceId: data.id,
        revision: doc._revision,
        actor,
        occurredAt: now,
      });
      return view(data.id, doc, currentTarget);
    },
    [businessActivityCollection.name],
  );
}
export async function listWorkTasks(site: string, input: unknown) {
  const data = taskListInput.parse(input);
  if (Date.parse(data.from) >= Date.parse(data.to)) {
    throw new CmsError("Invalid task window.", "BAD_REQUEST");
  }
  return withWorkTaskTransaction(async (tx) => {
    await assertFeatureEnabled(site, "cal", tx);
    const controls = await getFeatureControls(site, tx);
    const companiesEnabled = controls.features.some((f) => f.key === "b2bmode" && f.enabled);
    if (data.target) {
      await targetAvailable(tx, site, data.target, false);
    }
    const items: Array<ReturnType<typeof view>> = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await tx.queryDocuments({
        collections: [tasks],
        where: [{ field: "siteId", value: site, scalar: true }],
        sort: { field: "id", dir: "asc" },
        offset,
        limit: 1000,
      });
      for (const row of page.items) {
        const task = storedTask.parse(row.doc);
        const start = Date.parse(task.startsAt);
        if (
          (task.target.type === "company" && !companiesEnabled) ||
          start < Date.parse(data.from) ||
          start >= Date.parse(data.to) ||
          (data.state !== "all" && task.state !== data.state)
        ) {
          continue;
        }
        let currentTarget: Target;
        try {
          currentTarget = await targetAvailable(tx, site, task.target, true);
        } catch (error) {
          if (error instanceof CmsError && error.code === "NOT_FOUND") {
            continue;
          }
          throw error;
        }
        if (
          data.target &&
          (data.target.type !== currentTarget.type || data.target.id !== currentTarget.id)
        ) {
          continue;
        }
        items.push(view(row.id, row.doc, currentTarget));
      }
      if (page.items.length < 1000) {
        break;
      }
    }
    items.sort(
      (a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt) || a.id.localeCompare(b.id),
    );
    return {
      items: items.slice(data.offset, data.offset + data.limit),
      hasMore: items.length > data.offset + data.limit,
    };
  });
}

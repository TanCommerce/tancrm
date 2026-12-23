import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { contactMergeCollection } from "./contact-merge-model.ts";
import { activityCollection, identityLinkCollection } from "./incoming-model.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { assertFeatureEnabled } from "./feature-controls.ts";
import { storeConnectionCollection, storeOrderCollection } from "./store-sync-model.ts";
import { tagCollection, tagMembershipCollection } from "./contact-tag-model.ts";
import { statusSettingsCollection } from "./status-model.ts";
import { getStatusSettings } from "./status-settings.ts";
import { segmentCollection, segmentDefinition, segmentSaveInput } from "./contact-segment-model.ts";
import type { SegmentDefinition } from "./contact-segment-model.ts";

const index = (title: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("en-US").trim();
export const segmentDataCollections = [
  contactCollection.name,
  contactMergeCollection.name,
  activityCollection.name,
  tagCollection.name,
  tagMembershipCollection.name,
  statusSettingsCollection.name,
  segmentCollection.name,
  identityLinkCollection.name,
  featureControlsCollection.name,
  storeConnectionCollection.name,
  storeOrderCollection.name,
];
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Segments require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Segment locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [...segmentDataCollections].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function rows(tx: StorageOps, collection: string, site: string) {
  const result: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [{ field: "siteId", value: site, scalar: true }],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    result.push(...page.items);
    if (page.items.length < 1000) {
      return result;
    }
  }
}
async function validate(tx: StorageOps, site: string, definition: SegmentDefinition) {
  const settings = await getStatusSettings(site, tx);
  for (const condition of definition.conditions) {
    if (condition.field === "status" && !settings.statuses.some((s) => s.key === condition.value)) {
      throw new CmsError("Unknown contact status.", "BAD_REQUEST");
    }
    if (condition.field === "storeCustomer" || condition.field === "storeOrderCount") {
      await assertFeatureEnabled(site, "woo-sync", tx);
      const connection = await tx.getDocument(
        storeConnectionCollection.name,
        condition.connectionId,
      );
      if (!connection || connection.deletedAt || connection.doc.siteId !== site) {
        throw new CmsError("Store connection is unavailable.", "NOT_FOUND");
      }
    }
    if (condition.field === "tag") {
      const tag = await tx.getDocument(tagCollection.name, condition.value);
      if (!tag || tag.deletedAt || tag.doc.siteId !== site || tag.doc.state !== "active") {
        throw new CmsError("A segment tag is unavailable. Review the conditions.", "CONFLICT");
      }
    }
  }
}
type Facts = {
  name: string;
  email: string;
  status: string;
  tags: Set<string>;
  created: number | null;
  lastContact: number | null;
  storeCounts: Map<string, number>;
};
function matches(facts: Facts, condition: SegmentDefinition["conditions"][number]) {
  if (condition.field === "storeCustomer") {
    const linked = facts.storeCounts.has(condition.connectionId);
    return condition.operator === "isTrue" ? linked : !linked;
  }
  if (condition.field === "storeOrderCount") {
    const actual = facts.storeCounts.get(condition.connectionId);
    if (actual === undefined) {
      return false;
    }
    const expected = Number(condition.value);
    switch (condition.operator) {
      case "equal":
        return actual === expected;
      case "notEqual":
        return actual !== expected;
      case "greater":
        return actual > expected;
      case "less":
        return actual < expected;
      case "greaterEqual":
        return actual >= expected;
      case "lessEqual":
        return actual <= expected;
      case "range":
        return actual >= expected && actual <= Number(condition.end);
    }
  }
  if (condition.field === "tag") {
    return condition.operator === "has"
      ? facts.tags.has(condition.value)
      : !facts.tags.has(condition.value);
  }
  if (condition.field === "name" || condition.field === "email" || condition.field === "status") {
    const actual = normalize(facts[condition.field]);
    const expected = normalize(condition.value);
    return condition.operator === "equal"
      ? actual === expected
      : condition.operator === "notEqual"
        ? actual !== expected
        : actual.includes(expected);
  }
  const actual = facts[condition.field];
  if (condition.operator === "missing") {
    return actual === null;
  }
  if (condition.operator === "present") {
    return actual !== null;
  }
  if (actual === null || !("value" in condition)) {
    return false;
  }
  const value = Date.parse(condition.value);
  switch (condition.operator) {
    case "before":
      return actual < value;
    case "after":
      return actual > value;
    case "onOrBefore":
      return actual <= value;
    case "onOrAfter":
      return actual >= value;
    case "range":
      return actual >= value && actual < Date.parse(condition.end);
    case "contains":
    case "equal":
    case "notEqual":
      return false;
  }
}
export async function previewSegment(
  site: string,
  input: unknown,
  page: { offset?: number; limit?: number } = {},
  transactionContext?: StorageOps,
) {
  const definition = segmentDefinition.parse(input);
  const offset = z
    .int()
    .min(0)
    .max(1_000_000)
    .parse(page.offset ?? 0);
  const limit = z
    .int()
    .min(1)
    .max(100)
    .parse(page.limit ?? 25);
  const evaluate = async (tx: StorageOps) => {
    await validate(tx, site, definition);
    const contacts = await rows(tx, contactCollection.name, site);
    const needsTags = definition.conditions.some((c) => c.field === "tag");
    const needsCreated = definition.conditions.some((c) => c.field === "created");
    const needsContact = definition.conditions.some((c) => c.field === "lastContact");
    const memberships = new Map<string, Set<string>>();
    if (needsTags) {
      for (const row of await rows(tx, tagMembershipCollection.name, site)) {
        memberships.set(
          z.uuid().parse(row.doc.contactId),
          new Set(z.array(z.uuid()).parse(row.doc.tagIds)),
        );
      }
    }
    const storeIds = new Set(
      definition.conditions.flatMap((c) =>
        c.field === "storeCustomer" || c.field === "storeOrderCount" ? [c.connectionId] : [],
      ),
    );
    const parents = new Map<string, string>();
    if (needsContact || storeIds.size) {
      for (const row of await rows(tx, contactMergeCollection.name, site)) {
        const source = z.uuid().parse(row.doc.secondaryId);
        const target = z.uuid().parse(row.doc.primaryId);
        if (parents.has(source)) {
          throw new CmsError("Merged history needs review.", "CONFLICT");
        }
        parents.set(source, target);
      }
    }
    const resolveContact = (value: unknown) => {
      let id = z.uuid().parse(value);
      const seen = new Set<string>();
      while (parents.has(id)) {
        if (seen.has(id)) {
          throw new CmsError("Merged history needs review.", "CONFLICT");
        }
        seen.add(id);
        id = parents.get(id)!;
      }
      return id;
    };
    const storeCounts = new Map<string, Map<string, number>>();
    if (storeIds.size) {
      for (const row of await rows(tx, identityLinkCollection.name, site)) {
        if (
          row.doc.sourceId !== "native-store" ||
          row.doc.state !== "active" ||
          typeof row.doc.instanceId !== "string" ||
          !storeIds.has(row.doc.instanceId)
        ) {
          continue;
        }
        const id = resolveContact(row.doc.contactId);
        const counts = storeCounts.get(id) ?? new Map<string, number>();
        counts.set(row.doc.instanceId, 0);
        storeCounts.set(id, counts);
      }
      for (const row of await rows(tx, storeOrderCollection.name, site)) {
        if (typeof row.doc.connectionId !== "string" || !storeIds.has(row.doc.connectionId)) {
          continue;
        }
        const counts = storeCounts.get(resolveContact(row.doc.contactId));
        if (counts?.has(row.doc.connectionId)) {
          counts.set(row.doc.connectionId, counts.get(row.doc.connectionId)! + 1);
        }
      }
    }
    const last = new Map<string, number>();
    if (needsContact) {
      for (const row of await rows(tx, activityCollection.name, site)) {
        if (row.doc.activityKind !== "enquiry") {
          continue;
        }
        const id = resolveContact(row.doc.contactId);
        const time = Date.parse(z.string().parse(row.doc.occurredAt));
        if (!Number.isFinite(time)) {
          throw new CmsError("Contact history needs review.", "CONFLICT");
        }
        last.set(id, Math.max(last.get(id) ?? -Infinity, time));
      }
    }
    const result: Array<{ id: string; name: string; email: string; status: string }> = [];
    for (const row of contacts) {
      let created: number | null = null;
      if (needsCreated) {
        const revisions = await tx.listRevisions(contactCollection.name, row.id);
        const first = revisions.reduce<number | null>((min, rev) => {
          const time = Date.parse(rev.createdAt);
          return Number.isFinite(time) && (min === null || time < min) ? time : min;
        }, null);
        created = first;
      }
      const contact = z
        .object({ name: z.string(), email: z.string(), status: z.string() })
        .parse(row.doc);
      const facts: Facts = {
        ...contact,
        tags: memberships.get(row.id) ?? new Set(),
        created,
        lastContact: last.get(row.id) ?? null,
        storeCounts: storeCounts.get(row.id) ?? new Map<string, number>(),
      };
      const matched =
        definition.mode === "all"
          ? definition.conditions.every((c) => matches(facts, c))
          : definition.conditions.some((c) => matches(facts, c));
      if (matched) {
        result.push({ id: row.id, ...contact });
      }
    }
    result.sort((a, b) => a.name.localeCompare(b.name, "en-US") || a.id.localeCompare(b.id));
    return {
      items: result.slice(offset, offset + limit),
      hasMore: result.length > offset + limit,
      total: result.length,
    };
  };
  return transactionContext ? evaluate(transactionContext) : transaction(evaluate);
}

/** Read the saved definition and evaluate its current facts under the same locks. */
export async function previewSavedSegment(
  site: string,
  id: string,
  page: { offset?: number; limit?: number } = {},
) {
  z.uuid().parse(id);
  return transaction(async (tx) => {
    const row = await tx.getDocument(segmentCollection.name, id);
    if (!row || row.deletedAt || row.doc.siteId !== site) {
      throw new CmsError("Segment not found.", "NOT_FOUND");
    }
    const segment = view(id, row.doc);
    const result = await previewSegment(site, segment.definition, page, tx);
    return { ...result, segmentRevision: segment.revision, evaluatedAt: new Date().toISOString() };
  });
}
function view(id: string, doc: Record<string, unknown>) {
  return {
    id,
    name: z.string().parse(doc.name),
    definition: segmentDefinition.parse(doc.definition),
    revision: z.int().positive().parse(doc._revision),
  };
}
export async function getSegment(site: string, id: string) {
  z.uuid().parse(id);
  return transaction(async (tx) => {
    const row = await tx.getDocument(segmentCollection.name, id);
    if (!row || row.deletedAt || row.doc.siteId !== site) {
      throw new CmsError("Segment not found.", "NOT_FOUND");
    }
    return view(id, row.doc);
  });
}
export async function listSegments(site: string) {
  return transaction(async (tx) =>
    (await rows(tx, segmentCollection.name, site)).map((row) => view(row.id, row.doc)),
  );
}
export async function saveSegment(site: string, actor: string, input: unknown) {
  const data = segmentSaveInput.parse(input);
  return transaction(async (tx) => {
    const current = data.id ? await tx.getDocument(segmentCollection.name, data.id) : null;
    if (data.id && (!current || current.deletedAt || current.doc.siteId !== site)) {
      throw new CmsError("Segment not found.", "NOT_FOUND");
    }
    if ((current?.doc._revision ?? 0) !== data.revision) {
      throw new CmsError("Segment changed.", "CONFLICT");
    }
    const definition = segmentDefinition.parse({ mode: data.mode, conditions: data.conditions });
    await validate(tx, site, definition);
    const normalized = normalize(data.name);
    const duplicates = await tx.queryDocuments({
      collections: [segmentCollection.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "normalized", value: normalized, scalar: true },
      ],
    });
    if (duplicates.items.some((row) => row.id !== data.id)) {
      throw new CmsError("Segment name already exists.", "CONFLICT");
    }
    const id = data.id ?? crypto.randomUUID();
    const revision = data.revision + 1;
    const now = new Date().toISOString();
    const doc = {
      siteId: site,
      name: data.name,
      normalized,
      definition,
      updatedBy: actor,
      _revision: revision,
      _updatedAt: now,
    };
    await tx.putDocument(
      { collection: segmentCollection.name, id, doc, updatedAt: now },
      index(data.name),
    );
    await tx.insertRevision({
      id: crypto.randomUUID(),
      collection: segmentCollection.name,
      docId: id,
      revision,
      doc,
      actor,
      summary: "Saved CRM segment",
      createdAt: now,
    });
    return view(id, doc);
  });
}

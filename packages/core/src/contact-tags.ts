import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentIndex, StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { assertNoContactWebhook } from "./contacts.ts";
import { lockCustomCollections } from "./custom-fields.ts";
import {
  membershipInput,
  tagCollection,
  tagInput,
  tagMembershipCollection,
} from "./contact-tag-model.ts";

const tags = tagCollection.name;
const memberships = tagMembershipCollection.name;
const index = (title: string): DocumentIndex => ({
  published: false,
  locale: "en",
  slug: null,
  title,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const normalized = (label: string) =>
  label.normalize("NFKC").toLocaleLowerCase("en-US").replaceAll(/\s+/gu, " ");
const tagView = (id: string, doc: Record<string, unknown>) => ({
  id,
  label: z.string().parse(doc.label),
  state: z.enum(["active", "archived"]).parse(doc.state),
  revision: z.int().positive().parse(doc._revision),
});
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Tags require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    await lockCustomCollections(tx, [contactCollection.name, tags, memberships]);
    return fn(tx);
  });
}
async function rows(
  tx: StorageOps,
  collection: string,
  where: NonNullable<Parameters<StorageOps["queryDocuments"]>[0]["where"]>,
) {
  const result: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where,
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
async function requireContact(tx: StorageOps, site: string, id: string) {
  z.uuid().parse(id);
  const row = await tx.getDocument(contactCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw new CmsError("Contact not found.", "NOT_FOUND");
  }
}
async function membership(tx: StorageOps, site: string, id: string) {
  const row = await tx.getDocument(memberships, id);
  if (!row) {
    return { tagIds: [] as Array<string>, revision: 0 };
  }
  if (row.doc.siteId !== site || row.doc.contactId !== id) {
    throw new CmsError("Tag membership unavailable.", "NOT_FOUND");
  }
  return {
    tagIds: z.array(z.uuid()).parse(row.doc.tagIds),
    revision: z.int().positive().parse(row.doc._revision),
  };
}
async function activeTag(tx: StorageOps, site: string, id: string) {
  const row = await tx.getDocument(tags, id);
  if (!row || row.deletedAt || row.doc.siteId !== site || row.doc.state !== "active") {
    throw new CmsError("Tag not found or archived.", "NOT_FOUND");
  }
  return tagView(id, row.doc);
}
export async function listTags(site: string) {
  return transaction(async (tx) =>
    (await rows(tx, tags, [{ field: "siteId", value: site, scalar: true }]))
      .map((row) => tagView(row.id, row.doc))
      .sort((a, b) => a.label.localeCompare(b.label)),
  );
}
export async function saveContactTag(
  site: string,
  actor: string,
  input: z.output<typeof tagInput>,
) {
  const data = tagInput.parse(input);
  assertNoContactWebhook();
  return transaction(async (tx) => {
    const row = data.id ? await tx.getDocument(tags, data.id) : null;
    if (data.id && (!row || row.deletedAt || row.doc.siteId !== site)) {
      throw new CmsError("Tag not found.", "NOT_FOUND");
    }
    const current = row ? tagView(row.id, row.doc) : null;
    if ((current?.revision ?? 0) !== data.revision || current?.state === "archived") {
      throw new CmsError("Tag changed or was archived.", "CONFLICT");
    }
    const key = normalized(data.label);
    const matches = await rows(tx, tags, [
      { field: "siteId", value: site, scalar: true },
      { field: "normalized", value: key, scalar: true },
    ]);
    if (matches.some((match) => match.id !== data.id)) {
      throw new CmsError("A tag with this label already exists.", "CONFLICT");
    }
    const id = data.id ?? crypto.randomUUID();
    const revision = data.revision + 1;
    const state = data.state ?? "active";
    const now = new Date().toISOString();
    await tx.putDocument(
      {
        collection: tags,
        id,
        updatedAt: now,
        doc: {
          siteId: site,
          label: data.label,
          normalized: key,
          state,
          updatedBy: actor,
          _revision: revision,
          _updatedAt: now,
        },
      },
      index(data.label),
    );
    await tx.insertRevision({
      id: crypto.randomUUID(),
      collection: tags,
      docId: id,
      revision,
      doc: {
        siteId: site,
        label: data.label,
        normalized: key,
        state,
        updatedBy: actor,
        _revision: revision,
        _updatedAt: now,
      },
      actor,
      summary: "Updated CRM tag",
      createdAt: now,
    });
    return { id, label: data.label, state, revision };
  });
}
export async function getContactTags(site: string, contactId: string) {
  return transaction(async (tx) => {
    await requireContact(tx, site, contactId);
    const current = await membership(tx, site, contactId);
    const result = [];
    for (const id of current.tagIds) {
      const row = await tx.getDocument(tags, id);
      if (row && !row.deletedAt && row.doc.siteId === site && row.doc.state === "active") {
        result.push(tagView(id, row.doc));
      }
    }
    return { revision: current.revision, tags: result };
  });
}
async function writeMembership(
  tx: StorageOps,
  site: string,
  actor: string,
  contactId: string,
  tagIds: Array<string>,
  revision: number,
) {
  const now = new Date().toISOString();
  await tx.putDocument(
    {
      collection: memberships,
      id: contactId,
      updatedAt: now,
      doc: {
        siteId: site,
        contactId,
        tagIds,
        updatedBy: actor,
        _revision: revision,
        _updatedAt: now,
      },
    },
    index(contactId),
  );
  await tx.insertRevision({
    id: crypto.randomUUID(),
    collection: memberships,
    docId: contactId,
    revision,
    doc: {
      siteId: site,
      contactId,
      tagIds,
      updatedBy: actor,
      _revision: revision,
      _updatedAt: now,
    },
    actor,
    summary: "Updated CRM contact tags",
    createdAt: now,
  });
}
export async function setContactTags(
  site: string,
  actor: string,
  input: z.output<typeof membershipInput>,
) {
  const data = membershipInput.parse(input);
  assertNoContactWebhook();
  return transaction(async (tx) => {
    await requireContact(tx, site, data.contactId);
    const current = await membership(tx, site, data.contactId);
    const ids = [...data.tagIds].sort();
    for (const id of ids) {
      await activeTag(tx, site, id);
    }
    if (JSON.stringify([...current.tagIds].sort()) === JSON.stringify(ids)) {
      return { revision: current.revision };
    }
    if (current.revision !== data.revision) {
      throw new CmsError("Tags changed. Reload before saving.", "CONFLICT");
    }
    await writeMembership(tx, site, actor, data.contactId, ids, current.revision + 1);
    return { revision: current.revision + 1 };
  });
}
export async function mergeTagSnapshot(
  tx: StorageOps,
  site: string,
  primaryId: string,
  secondaryId: string,
) {
  const primary = await membership(tx, site, primaryId);
  const secondary = await membership(tx, site, secondaryId);
  const activeIds: Array<string> = [];
  const versions: Array<[string, number]> = [];
  for (const id of [...new Set([...primary.tagIds, ...secondary.tagIds])].sort()) {
    const row = await tx.getDocument(tags, id);
    if (!row || row.doc.siteId !== site) {
      throw new CmsError("Tag membership unavailable.", "CONFLICT");
    }
    const view = tagView(id, row.doc);
    versions.push([id, view.revision]);
    if (view.state === "active" && secondary.tagIds.includes(id)) {
      activeIds.push(id);
    }
  }
  return { primary, secondary, activeIds, versions };
}
export async function applyMergedTags(
  tx: StorageOps,
  site: string,
  actor: string,
  primaryId: string,
  plan: Awaited<ReturnType<typeof mergeTagSnapshot>>,
) {
  const ids = [...new Set([...plan.primary.tagIds, ...plan.activeIds])].sort();
  if (ids.length > 100) {
    throw new CmsError("Merged contact exceeds the tag limit.", "CONFLICT");
  }
  if (ids.length !== plan.primary.tagIds.length) {
    await writeMembership(tx, site, actor, primaryId, ids, plan.primary.revision + 1);
  }
}

/** Add validated tags while the caller holds contact, tag and membership locks. */
export async function addContactTagsInTransaction(
  tx: StorageOps,
  site: string,
  actor: string,
  contactId: string,
  tagIds: Array<string>,
) {
  await requireContact(tx, site, contactId);
  const current = await membership(tx, site, contactId);
  for (const id of tagIds) {
    await activeTag(tx, site, id);
  }
  const next = [...new Set([...current.tagIds, ...tagIds])].sort();
  if (next.length !== current.tagIds.length) {
    await writeMembership(tx, site, actor, contactId, next, current.revision + 1);
  }
}
export async function validateContactTagsInTransaction(
  tx: StorageOps,
  site: string,
  ids: Array<string>,
) {
  for (const id of new Set(ids)) {
    await activeTag(tx, site, id);
  }
}

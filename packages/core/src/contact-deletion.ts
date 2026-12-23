import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentIndex, StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { companyAssociationCollection, companyAssociationDocumentSchema } from "./company-model.ts";
import {
  identityLinkCollection,
  identityLinkSchema,
  portalGrantCollection,
  portalGrantSchema,
} from "./incoming-model.ts";

export const deleteContactInput = z.strictObject({ id: z.uuid(), revision: z.int().positive() });
const index = (id: string, deletedAt: string | null = null): DocumentIndex => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt,
});

async function linkedRows(tx: StorageOps, collection: string, siteId: string, contactId: string) {
  const rows = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [
        { field: "siteId", value: siteId, scalar: true },
        { field: "contactId", value: contactId, scalar: true },
        { field: "state", value: "active", scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    rows.push(...page.items);
    if (page.items.length < 1000) {
      return rows;
    }
  }
}

export async function deleteContact(
  siteId: string,
  actor: string,
  input: z.output<typeof deleteContactInput>,
) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Contact deletion requires writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction((tx) => deleteContactInTransaction(tx, siteId, actor, input));
}

/** Caller holds an atomic transaction. Collection locks are acquired in sorted order. */
export async function deleteContactInTransaction(
  tx: StorageOps,
  siteId: string,
  actor: string,
  input: z.output<typeof deleteContactInput>,
) {
  if (!tx.lockCollection) {
    throw new CmsError(
      "Contact deletion requires collection locking.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  for (const name of [
    contactCollection.name,
    companyAssociationCollection.name,
    identityLinkCollection.name,
    portalGrantCollection.name,
  ].sort()) {
    await tx.lockCollection(name);
  }
  const record = await tx.getDocument(contactCollection.name, input.id);
  if (!record || record.deletedAt || record.doc.siteId !== siteId) {
    throw new CmsError("Contact not found.", "NOT_FOUND");
  }
  if (record.doc._revision !== input.revision) {
    throw new CmsError("Contact changed. Reload before deleting.", "CONFLICT", {
      reason: "STALE_REVISION",
    });
  }
  const now = new Date().toISOString();
  const [associations, links, grants] = await Promise.all([
    linkedRows(tx, companyAssociationCollection.name, siteId, input.id),
    linkedRows(tx, identityLinkCollection.name, siteId, input.id),
    linkedRows(tx, portalGrantCollection.name, siteId, input.id),
  ]);
  for (const row of associations) {
    const { _revision, _updatedAt: _stamp, published: _published, ...fields } = row.doc;
    const doc = companyAssociationDocumentSchema.parse({
      ...fields,
      state: "removed",
      removedAt: now,
      removedBy: actor,
    });
    await tx.putDocument(
      {
        collection: companyAssociationCollection.name,
        id: row.id,
        updatedAt: now,
        doc: { ...doc, _revision: Number(_revision ?? 0) + 1, _updatedAt: now },
      },
      index(row.id),
    );
  }
  for (const row of links) {
    const doc = identityLinkSchema.parse({
      id: row.id,
      ...row.doc,
      state: "revoked",
      revokedAt: now,
      revokedBy: actor,
    });
    const { id, ...fields } = doc;
    await tx.putDocument(
      { collection: identityLinkCollection.name, id, doc: fields, updatedAt: now },
      index(id),
    );
  }
  for (const row of grants) {
    const doc = portalGrantSchema.parse({
      id: row.id,
      ...row.doc,
      state: "revoked",
      revokedAt: now,
      revokedBy: actor,
    });
    const { id, ...fields } = doc;
    await tx.putDocument(
      { collection: portalGrantCollection.name, id, doc: fields, updatedAt: now },
      index(id),
    );
  }
  await tx.putDocument(
    {
      collection: contactCollection.name,
      id: input.id,
      updatedAt: now,
      doc: {
        siteId,
        deletedAt: now,
        deletedBy: actor,
        _revision: input.revision + 1,
        _updatedAt: now,
      },
    },
    index(input.id, now),
  );
  return { id: input.id, revision: input.revision + 1, deletedAt: now };
}

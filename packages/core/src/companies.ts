import {
  appendBusinessActivity,
  businessActivityCollection,
  businessActivityView,
} from "./business-activity.ts";
import { CmsError, getCmsConfig } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type {
  DocumentIndex,
  DocumentRecord,
  StorageOps,
  WhereClause,
} from "@tanstack/cms-core/storage";
import { z } from "zod";
import { statusKey } from "./status-model.ts";
import { contactCollection } from "./definition.ts";
import { applyCustomFieldValues, customFieldChangesSchema } from "./custom-fields.ts";
import type { CustomFieldChange } from "./custom-fields.ts";
import {
  customFieldConfigurationCollection,
  customFieldValueCollection,
} from "./custom-field-model.ts";
import {
  companyAssociationCollection,
  companyAssociationDocumentSchema,
  companyAssociationSchema,
  companyCollection,
  companyDocumentSchema,
  companyProfileSchema,
  companyRecordSchema,
  companySearchInput as companySearchSchema,
} from "./company-model.ts";

const companies = companyCollection.name;
const associations = companyAssociationCollection.name;
const contacts = contactCollection.name;
type CompanyDetails = z.output<typeof companyProfileSchema>;
type CompanyPatch = z.output<ReturnType<typeof companyProfileSchema.partial>>;
type CompanySearch = z.output<typeof companySearchSchema>;

function privateIndex(id: string, deletedAt: string | null = null): DocumentIndex {
  return {
    published: false,
    locale: "en",
    slug: null,
    title: id,
    publishAt: null,
    unpublishAt: null,
    deletedAt,
  };
}

function associationView(id: string, doc: Record<string, unknown>) {
  const { _revision, _updatedAt: _stamp, published: _published, ...publicDoc } = doc;
  return companyAssociationSchema.parse({
    ...publicDoc,
    id,
    revision: typeof _revision === "number" ? _revision : 0,
  });
}

function contactSummary(id: string, doc: Record<string, unknown>) {
  return z
    .strictObject({
      id: z.uuid(),
      name: z.string(),
      email: z.string(),
      status: statusKey,
    })
    .parse({ id, name: doc.name, email: doc.email, status: doc.status });
}

function companySummary(record: Company) {
  return {
    id: record.id,
    name: record.name,
    status: record.status,
    ...(record.email ? { email: record.email } : null),
  };
}

function assertStorage(storage: Awaited<ReturnType<typeof getStorage>>) {
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Company records require writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
}

function companyView(id: string, doc: Record<string, unknown>) {
  const { _revision, _updatedAt: _stamp, published: _published, ...publicDoc } = doc;
  return companyRecordSchema.parse({
    ...publicDoc,
    id,
    revision: typeof _revision === "number" ? _revision : 0,
  });
}

function recordNotFound() {
  return new CmsError("Company not found.", "NOT_FOUND");
}

function ensureNoCompanyWebhook() {
  const configured = getCmsConfig().webhooks?.some(
    (hook) =>
      (!hook.collections || hook.collections.includes(companies)) &&
      hook.events?.some((event) => event === "document.created" || event === "document.updated"),
  );
  if (configured) {
    throw new CmsError("Exclude CRM companies from CMS webhooks before saving.", "NOT_CONFIGURED");
  }
}

async function lockCollections(tx: StorageOps, names: Array<string>) {
  if (!tx.lockCollection) {
    throw new CmsError("Company writes require collection locking.", "STORAGE_CAPABILITY_MISSING");
  }
  for (const name of [...new Set(names)].sort()) {
    await tx.lockCollection(name);
  }
}

async function putCompany(
  tx: StorageOps,
  id: string,
  doc: Record<string, unknown>,
  revision: number,
  now: string,
) {
  const persisted = { ...doc, _revision: revision, _updatedAt: now } as DocumentRecord["doc"];
  await tx.putDocument(
    { collection: companies, id, doc: persisted, updatedAt: now },
    privateIndex(id, typeof doc.deletedAt === "string" ? doc.deletedAt : null),
  );
}

export async function getCompany(siteId: string, id: string) {
  const storage = await getStorage();
  assertStorage(storage);
  const record = await storage.getDocument(companies, id);
  if (!record || record.doc.siteId !== siteId || record.doc.deletedAt) {
    throw recordNotFound();
  }
  return companyView(record.id, record.doc);
}

export async function searchCompanies(siteId: string, input: CompanySearch) {
  const storage = await getStorage();
  assertStorage(storage);
  const where: Array<WhereClause> = [
    { field: "siteId", value: siteId, scalar: true },
    { field: "deletedAt", op: "exists", value: false },
  ];
  if (input.status) {
    where.push({ field: "status", value: input.status, scalar: true });
  }
  if (input.query) {
    where.push({
      or: [
        { field: "name", op: "contains", value: input.query },
        { field: "email", op: "contains", value: input.query },
      ],
    });
  }
  const result = await storage.queryDocuments({
    collections: [companies],
    where,
    sort: { field: "id", dir: "asc" },
    offset: input.offset,
    limit: input.limit + 1,
  });
  return {
    items: result.items.slice(0, input.limit).map(({ id, doc }) => companyView(id, doc)),
    hasMore: result.items.length > input.limit,
  };
}

export async function saveCompany(
  siteId: string,
  actor: string,
  details: CompanyDetails | CompanyPatch,
  edit?: { id: string; revision: number },
  customFields?: Array<CustomFieldChange>,
) {
  ensureNoCompanyWebhook();
  const storage = await getStorage();
  assertStorage(storage);
  const now = new Date().toISOString();
  const parsed = edit
    ? companyProfileSchema.partial().parse(details)
    : companyProfileSchema.parse(details);
  return storage.transaction(async (tx) => {
    await lockCollections(tx, [
      companies,
      businessActivityCollection.name,
      ...(customFields
        ? [customFieldConfigurationCollection.name, customFieldValueCollection.name]
        : []),
    ]);
    const id = edit?.id ?? crypto.randomUUID();
    const current = edit ? await tx.getDocument(companies, id) : undefined;
    if (edit && (!current || current.doc.siteId !== siteId || current.doc.deletedAt)) {
      throw recordNotFound();
    }
    if (edit && current?.doc._revision !== edit.revision) {
      throw new CmsError("Company changed. Reload before saving.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    const currentProfile = current
      ? companyProfileSchema.parse(
          Object.fromEntries(
            Object.entries(current.doc).filter(([key]) =>
              Object.hasOwn(companyProfileSchema.shape, key),
            ),
          ),
        )
      : {};
    const patch = edit
      ? Object.fromEntries(
          Object.keys(details)
            .filter((key) => Object.hasOwn(companyProfileSchema.shape, key))
            .map((key) => [key, (parsed as Record<string, unknown>)[key]]),
        )
      : parsed;
    const doc = companyDocumentSchema.parse({
      ...currentProfile,
      ...patch,
      siteId,
      createdAt: current?.doc.createdAt ?? now,
      updatedAt: now,
      createdBy: current?.doc.createdBy ?? actor,
      updatedBy: actor,
    });
    await putCompany(tx, id, doc, edit ? edit.revision + 1 : 1, now);
    if (!edit) {
      await appendBusinessActivity(tx, {
        siteId,
        target: { type: "company", id },
        type: "company-created",
        sourceId: id,
        revision: 1,
        actor,
        occurredAt: now,
      });
    }
    if (customFields) {
      await applyCustomFieldValues(tx, siteId, actor, "company", id, customFields);
    }
    return companyView(id, { ...doc, _revision: edit ? edit.revision + 1 : 1 });
  });
}

export async function listCompanyBusinessActivity(
  site: string,
  companyId: string,
  page: { offset?: number; limit?: number } = {},
) {
  z.uuid().parse(companyId);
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
  const storage = await getStorage();
  assertStorage(storage);
  return storage.transaction(async (tx) => {
    await lockCollections(tx, [companies, businessActivityCollection.name]);
    const company = await tx.getDocument(companies, companyId);
    if (!company || company.deletedAt || company.doc.siteId !== site || company.doc.deletedAt) {
      throw recordNotFound();
    }
    const events: Array<ReturnType<typeof businessActivityView>> = [];
    for (let start = 0; ; start += 1000) {
      const rows = await tx.queryDocuments({
        collections: [businessActivityCollection.name],
        where: [
          { field: "siteId", value: site, scalar: true },
          { field: "targetType", value: "company", scalar: true },
          { field: "targetId", value: companyId, scalar: true },
        ],
        sort: { field: "id", dir: "asc" },
        offset: start,
        limit: 1000,
      });
      events.push(...rows.items.map((row) => businessActivityView(row.id, row.doc)));
      if (rows.items.length < 1000) {
        break;
      }
    }
    events.sort(
      (a, b) => Date.parse(b.occurredAt) - Date.parse(a.occurredAt) || a.id.localeCompare(b.id),
    );
    return {
      items: events
        .slice(offset, offset + limit)
        .map(({ id, type, body, actor, occurredAt }) => ({ id, type, body, actor, occurredAt })),
      hasMore: events.length > offset + limit,
    };
  });
}

export const associateCompanyInput = z.strictObject({ contactId: z.uuid(), companyId: z.uuid() });
export const unlinkCompanyInput = z.strictObject({ id: z.uuid(), revision: z.int().positive() });
export const companyContactsInput = z.strictObject({
  companyId: z.uuid(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});
export const contactCompaniesInput = z.strictObject({
  contactId: z.uuid(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});

function associationRecord(id: string, doc: Record<string, unknown>) {
  return associationView(id, doc);
}

async function putAssociation(
  tx: StorageOps,
  record: z.output<typeof companyAssociationDocumentSchema>,
  revision: number,
  now: string,
) {
  const doc = { ...record, _revision: revision, _updatedAt: now } as DocumentRecord["doc"];
  const id = crypto.randomUUID();
  await tx.putDocument({ collection: associations, id, doc, updatedAt: now }, privateIndex(id));
  return associationView(id, doc);
}

async function requireActiveContact(tx: StorageOps, siteId: string, id: string) {
  const record = await tx.getDocument(contacts, id);
  if (!record || record.deletedAt || (record.doc.siteId && record.doc.siteId !== siteId)) {
    throw new CmsError("CRM record not found.", "NOT_FOUND");
  }
  return record;
}

async function requireActiveCompany(tx: StorageOps, siteId: string, id: string) {
  const record = await tx.getDocument(companies, id);
  if (!record || record.doc.siteId !== siteId || record.doc.deletedAt) {
    throw recordNotFound();
  }
  return record;
}

export async function associateCompany(
  siteId: string,
  actor: string,
  input: z.output<typeof associateCompanyInput>,
) {
  const storage = await getStorage();
  assertStorage(storage);
  const now = new Date().toISOString();
  return storage.transaction(async (tx) => {
    await lockCollections(tx, [companies, associations, contacts]);
    await requireActiveContact(tx, siteId, input.contactId);
    await requireActiveCompany(tx, siteId, input.companyId);
    const existing = await tx.queryDocuments({
      collections: [associations],
      where: [
        { field: "siteId", value: siteId, scalar: true },
        { field: "contactId", value: input.contactId, scalar: true },
        { field: "companyId", value: input.companyId, scalar: true },
        { field: "state", value: "active", scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      limit: 2,
    });
    if (existing.items.length > 1) {
      throw new CmsError("Company relationship state is conflicting.", "CONFLICT");
    }
    if (existing.items[0]) {
      return associationRecord(existing.items[0].id, existing.items[0].doc);
    }
    const record = companyAssociationDocumentSchema.parse({
      siteId,
      contactId: input.contactId,
      companyId: input.companyId,
      state: "active",
      createdAt: now,
      createdBy: actor,
    });
    return putAssociation(tx, record, 1, now);
  });
}

export async function unlinkCompany(
  siteId: string,
  actor: string,
  input: z.output<typeof unlinkCompanyInput>,
) {
  const storage = await getStorage();
  assertStorage(storage);
  const now = new Date().toISOString();
  return storage.transaction(async (tx) => {
    await lockCollections(tx, [companies, associations, contacts]);
    const stored = await tx.getDocument(associations, input.id);
    if (!stored || stored.doc.siteId !== siteId) {
      throw new CmsError("CRM record not found.", "NOT_FOUND");
    }
    const current = associationRecord(stored.id, stored.doc);
    if (current.revision !== input.revision) {
      throw new CmsError("Company relationship changed. Reload before saving.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    if (current.state === "removed") {
      return current;
    }
    await requireActiveContact(tx, siteId, current.contactId);
    await requireActiveCompany(tx, siteId, current.companyId);
    const { id: _id, revision: _revision, ...currentDoc } = current;
    const removed = companyAssociationDocumentSchema.parse({
      ...currentDoc,
      state: "removed",
      removedAt: now,
      removedBy: actor,
    });
    const doc = {
      ...removed,
      _revision: current.revision + 1,
      _updatedAt: now,
    } as DocumentRecord["doc"];
    await tx.putDocument(
      { collection: associations, id: current.id, doc, updatedAt: now },
      privateIndex(current.id),
    );
    return associationView(current.id, doc);
  });
}

async function activeRelationships(
  siteId: string,
  page: { offset: number; limit: number },
  filter: { field: "companyId" | "contactId"; id: string },
) {
  const storage = await getStorage();
  assertStorage(storage);
  const result = await storage.queryDocuments({
    collections: [associations],
    where: [
      { field: "siteId", value: siteId, scalar: true },
      { field: filter.field, value: filter.id, scalar: true },
      { field: "state", value: "active", scalar: true },
    ],
    sort: { field: "id", dir: "asc" },
    offset: page.offset,
    limit: page.limit + 1,
  });
  return { records: result.items.slice(0, page.limit), hasMore: result.items.length > page.limit };
}

export async function listCompanyContacts(
  siteId: string,
  input: z.output<typeof companyContactsInput>,
) {
  const storage = await getStorage();
  assertStorage(storage);
  await requireActiveCompany(storage, siteId, input.companyId);
  const page = await activeRelationships(siteId, input, {
    field: "companyId",
    id: input.companyId,
  });
  const items = await Promise.all(
    page.records.map(async (row) => {
      const relationship = associationView(row.id, row.doc);
      const person = await storage.getDocument(contacts, relationship.contactId);
      if (!person || person.deletedAt || (person.doc.siteId && person.doc.siteId !== siteId)) {
        throw new CmsError("CRM record not found.", "NOT_FOUND");
      }
      return {
        associationId: row.id,
        associationRevision: relationship.revision,
        contactId: relationship.contactId,
        ...contactSummary(person.id, person.doc),
      };
    }),
  );
  return { items, hasMore: page.hasMore };
}

export async function listContactCompanies(
  siteId: string,
  input: z.output<typeof contactCompaniesInput>,
) {
  const storage = await getStorage();
  assertStorage(storage);
  const person = await storage.getDocument(contacts, input.contactId);
  if (!person || person.deletedAt || (person.doc.siteId && person.doc.siteId !== siteId)) {
    throw new CmsError("CRM record not found.", "NOT_FOUND");
  }
  const page = await activeRelationships(siteId, input, {
    field: "contactId",
    id: input.contactId,
  });
  const items = await Promise.all(
    page.records.map(async (row) => {
      const relationship = associationView(row.id, row.doc);
      const storedCompany = await storage.getDocument(companies, relationship.companyId);
      if (!storedCompany || storedCompany.doc.siteId !== siteId || storedCompany.doc.deletedAt) {
        throw recordNotFound();
      }
      return {
        associationId: row.id,
        associationRevision: relationship.revision,
        companyId: storedCompany.id,
        ...companySummary(companyView(storedCompany.id, storedCompany.doc)),
      };
    }),
  );
  return { items, hasMore: page.hasMore };
}

export const removeCompanyInput = z.strictObject({ id: z.uuid(), revision: z.int().positive() });

export async function removeCompany(
  siteId: string,
  actor: string,
  input: z.output<typeof removeCompanyInput>,
) {
  const storage = await getStorage();
  assertStorage(storage);
  const now = new Date().toISOString();
  return storage.transaction(async (tx) => {
    await lockCollections(tx, [companies, associations, contacts]);
    const stored = await tx.getDocument(companies, input.id);
    if (!stored || stored.doc.siteId !== siteId || stored.doc.deletedAt) {
      throw recordNotFound();
    }
    const current = companyView(stored.id, stored.doc);
    if (current.revision !== input.revision) {
      throw new CmsError("Company changed. Reload before removing it.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }

    const where: Array<WhereClause> = [
      { field: "siteId", value: siteId, scalar: true },
      { field: "companyId", value: current.id, scalar: true },
      { field: "state", value: "active", scalar: true },
    ];
    const first = await tx.queryDocuments({
      collections: [associations],
      where,
      sort: { field: "id", dir: "asc" },
      limit: 1000,
    });
    const activeLinks = [...first.items];
    for (let offset = activeLinks.length; offset < first.total; offset += 1000) {
      const page = await tx.queryDocuments({
        collections: [associations],
        where,
        sort: { field: "id", dir: "asc" },
        offset,
        limit: 1000,
      });
      activeLinks.push(...page.items);
    }

    const companyDoc = companyDocumentSchema.parse({
      ...Object.fromEntries(
        Object.entries(stored.doc).filter(([key]) =>
          Object.hasOwn(companyDocumentSchema.shape, key),
        ),
      ),
      updatedAt: now,
      updatedBy: actor,
      deletedAt: now,
      deletedBy: actor,
    });
    await putCompany(tx, current.id, companyDoc, current.revision + 1, now);

    for (const link of activeLinks) {
      const existing = associationRecord(link.id, link.doc);
      if (
        existing.state !== "active" ||
        existing.siteId !== siteId ||
        existing.companyId !== current.id
      ) {
        throw new CmsError(
          "Company relationship state changed. Reload before removing.",
          "CONFLICT",
        );
      }
      await requireActiveContact(tx, siteId, existing.contactId);
      const { id: _id, revision: _revision, ...currentDoc } = existing;
      const removed = companyAssociationDocumentSchema.parse({
        ...currentDoc,
        state: "removed",
        removedAt: now,
        removedBy: actor,
      });
      const doc = {
        ...removed,
        _revision: existing.revision + 1,
        _updatedAt: now,
      } as DocumentRecord["doc"];
      await tx.putDocument(
        { collection: associations, id: existing.id, doc, updatedAt: now },
        privateIndex(existing.id),
      );
    }

    return companyView(current.id, { ...companyDoc, _revision: current.revision + 1 });
  });
}

export const companyCreateInput = companyProfileSchema.extend({
  customFields: customFieldChangesSchema.optional(),
});
export const companyUpdateInput = z.strictObject({
  ...companyProfileSchema.partial().shape,
  customFields: customFieldChangesSchema.optional(),
  id: z.uuid(),
  revision: z.int().positive(),
});
export const companyGetInput = z.strictObject({ id: z.uuid() });
export const companySearchOperationInput = companySearchSchema;
export type Company = z.output<typeof companyRecordSchema>;

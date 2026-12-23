import { proposalCollection } from "./proposal-draft-model.ts";
import { invoiceCollection } from "./invoice-model.ts";
import { receiptCollection } from "./receipt-ledger-model.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { assertFeatureEnabled } from "./feature-controls.ts";
import { createHash } from "node:crypto";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentRecord, StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { companyCollection } from "./company-model.ts";
import {
  customFieldConfigurationCollection,
  customFieldConfigurationSchema,
  customFieldDefinitionSchema,
  customFieldObjectTypeSchema,
  customFieldValueCollection,
  customFieldValueSchema,
} from "./custom-field-model.ts";
import type {
  CustomFieldDefinition,
  CustomFieldObjectType,
  CustomFieldValue,
} from "./custom-field-model.ts";

const configs = customFieldConfigurationCollection.name;
const values = customFieldValueCollection.name;
export const customFieldSettingsInput = z.strictObject({ objectType: customFieldObjectTypeSchema });
export const updateCustomFieldSettingsInput = customFieldSettingsInput.extend({
  revision: z.int().nonnegative(),
  fields: z.array(customFieldDefinitionSchema),
});
const reserved = new Set([
  "id",
  "status",
  "siteid",
  "revision",
  "_revision",
  "createdat",
  "updatedat",
  "createdby",
  "updatedby",
  "deletedat",
  "deletedby",
  "state",
  "permissions",
  "access",
  ...contactCollection.fields.map((f) => f.name.toLowerCase()),
  ...companyCollection.fields.map((f) => f.name.toLowerCase()),
]);
const idFor = (site: string, type: string) =>
  createHash("sha256")
    .update(JSON.stringify([site, type]))
    .digest("hex");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
function assertStorage(storage: Awaited<ReturnType<typeof getStorage>>) {
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Custom fields require writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
}
export async function lockCustomCollections(tx: StorageOps, names: Array<string>) {
  if (!tx.lockCollection) {
    throw new CmsError("Custom fields require collection locking.", "STORAGE_CAPABILITY_MISSING");
  }
  for (const name of [...new Set(names)].sort()) {
    await tx.lockCollection(name);
  }
}
function view(doc: Record<string, unknown>) {
  const parsed = customFieldConfigurationSchema.parse({
    siteId: doc.siteId,
    objectType: doc.objectType,
    fields: doc.fields,
    revision: doc._revision,
    updatedAt: doc.updatedAt,
    updatedBy: doc.updatedBy,
  });
  return { objectType: parsed.objectType, fields: parsed.fields, revision: parsed.revision };
}
export async function getCustomFieldConfiguration(
  siteId: string,
  objectType: CustomFieldObjectType,
) {
  const record = await (await getStorage()).getDocument(configs, idFor(siteId, objectType));
  return record && !record.deletedAt ? view(record.doc) : { objectType, fields: [], revision: 0 };
}
export function validateCustomFieldValue(
  field: CustomFieldDefinition,
  input: unknown,
): CustomFieldValue["value"] {
  const bytes = (s: string, max: number) => new TextEncoder().encode(s).length <= max;
  switch (field.type) {
    case "text":
    case "textarea":
      if (typeof input !== "string" || !bytes(input, field.type === "text" ? 4096 : 32_768)) {
        break;
      }
      return input;
    case "tel":
      if (typeof input !== "string" || !bytes(input.trim(), 64)) {
        break;
      }
      return input.trim();
    case "email": {
      const parsed = z
        .email()
        .max(254)
        .safeParse(typeof input === "string" ? input.trim().toLowerCase() : input);
      if (parsed.success) {
        return parsed.data;
      }
      break;
    }
    case "date":
      if (
        typeof input === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(input) &&
        !Number.isNaN(Date.parse(input)) &&
        new Date(input).toISOString().slice(0, 10) === input
      ) {
        return input;
      }
      break;
    case "select":
    case "radio":
      if (typeof input === "string" && field.options?.includes(input)) {
        return input;
      }
      break;
    case "checkbox":
      if (
        Array.isArray(input) &&
        new Set(input).size === input.length &&
        input.every((v) => typeof v === "string" && field.options?.includes(v))
      ) {
        return input as Array<string>;
      }
      break;
    case "numberint":
      if (typeof input === "number" && Number.isSafeInteger(input)) {
        return input;
      }
      break;
    case "price":
    case "numberfloat":
      if (
        typeof input === "string" &&
        /^-?(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(input) &&
        input.replaceAll(/[^0-9]/g, "").length <= 24
      ) {
        return input;
      }
      break;
    case "autonumber":
      if (typeof input === "string" && /^[A-Za-z0-9_-]{1,144}$/.test(input)) {
        return input;
      }
      break;
  }
  throw new CmsError("Invalid custom field value.", "BAD_REQUEST");
}
export async function saveCustomFieldConfiguration(
  siteId: string,
  actor: string,
  raw: z.output<typeof updateCustomFieldSettingsInput>,
) {
  const input = updateCustomFieldSettingsInput.parse(raw);
  const storage = await getStorage();
  assertStorage(storage);
  return storage.transaction(async (tx) => {
    await lockCustomCollections(tx, [configs, values]);
    const id = idFor(siteId, input.objectType);
    const current = await tx.getDocument(configs, id);
    const prior = current && !current.deletedAt ? view(current.doc) : { fields: [], revision: 0 };
    if (prior.revision !== input.revision) {
      throw new CmsError("Custom field settings changed. Reload before saving.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    const fields = [...input.fields];
    for (const old of prior.fields) {
      const replacement = fields.find((f) => f.key === old.key);
      if (!replacement) {
        fields.push({ ...old, state: "retired" });
      } else if (old.autoNumber && !replacement.autoNumber) {
        throw new CmsError("An auto-number field cannot change type.", "BAD_REQUEST");
      } else if (
        old.autoNumber &&
        replacement.autoNumber &&
        replacement.autoNumber.nextNumber < old.autoNumber.nextNumber
      ) {
        throw new CmsError("Auto-number cannot decrease.", "BAD_REQUEST");
      }
    }
    for (const f of fields) {
      if (reserved.has(f.key.toLowerCase())) {
        throw new CmsError("Protected field key.", "BAD_REQUEST");
      }
    }
    const now = new Date().toISOString();
    const parsed = customFieldConfigurationSchema.safeParse({
      siteId,
      objectType: input.objectType,
      fields,
      revision: prior.revision + 1,
      updatedAt: now,
      updatedBy: actor,
    });
    if (!parsed.success) {
      throw new CmsError("Invalid custom field configuration.", "BAD_REQUEST");
    }
    let offset = 0;
    for (;;) {
      const page = await tx.queryDocuments({
        collections: [values],
        where: [
          { field: "siteId", value: siteId, scalar: true },
          { field: "objectType", value: input.objectType, scalar: true },
        ],
        offset,
        limit: 100,
      });
      for (const row of page.items) {
        const { _revision, _updatedAt: _stamp, published: _published, ...data } = row.doc;
        const saved = customFieldValueSchema.parse(data);
        const field = fields.find((f) => f.key === saved.fieldKey);
        if (!field) {
          throw new CmsError("Custom field value has no definition.", "CONFLICT");
        }
        const previous = prior.fields.find((f) => f.key === saved.fieldKey);
        if (
          field.type === "autonumber" &&
          previous?.type !== "autonumber" &&
          saved.value !== null
        ) {
          throw new CmsError("Existing values cannot become auto numbers.", "CONFLICT");
        }
        if (saved.value !== null) {
          validateCustomFieldValue(field, saved.value);
        }
      }
      if (page.items.length < 100) {
        break;
      }
      offset += page.items.length;
    }
    const { revision, ...doc } = parsed.data;
    const persisted = { ...doc, _revision: revision, _updatedAt: now } as DocumentRecord["doc"];
    await tx.putDocument({ collection: configs, id, doc: persisted, updatedAt: now }, index(id));
    return view(persisted);
  });
}
export { customFieldValueSchema };

const fieldKey = z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/);
export const customFieldOwnerType = z.enum([
  "contact",
  "company",
  "quote",
  "invoice",
  "transaction",
]);
export const customFieldValueReadInput = z.strictObject({
  ownerType: customFieldOwnerType,
  ownerId: z.uuid(),
});
export const customFieldChangeSchema = z.strictObject({
  key: fieldKey,
  addressSlot: z.enum(["primary", "secondary"]).optional(),
  revision: z.int().nonnegative(),
  value: z.unknown().optional(),
});
export const customFieldChangesSchema = z.array(customFieldChangeSchema).min(1).max(384);
export const customFieldValueUpdateInput = customFieldValueReadInput.extend({
  ownerRevision: z.int().positive(),
  fields: customFieldChangesSchema,
});
export type CustomFieldChange = z.output<typeof customFieldChangeSchema>;
type OwnerType = z.output<typeof customFieldOwnerType>;
const ownerCollections = {
  contact: contactCollection.name,
  company: companyCollection.name,
  quote: proposalCollection.name,
  invoice: invoiceCollection.name,
  transaction: receiptCollection.name,
} as const;

function ownerCollection(type: OwnerType) {
  return ownerCollections[type];
}
const ownerFeatures = {
  quote: "quotebuilder",
  invoice: "invbuilder",
  transaction: "transactions",
} as const;
function ownerRevision(type: OwnerType, doc: Record<string, unknown>) {
  return z
    .int()
    .positive()
    .parse(type === "transaction" ? doc.revision : doc._revision);
}
function valueId(site: string, type: OwnerType, id: string, slot: string | undefined, key: string) {
  return createHash("sha256")
    .update(JSON.stringify([site, type, id, slot ?? null, key]))
    .digest("hex");
}
function valueView(doc: Record<string, unknown>) {
  const { _revision, _updatedAt: _stamp, published: _published, ...data } = doc;
  return customFieldValueSchema.parse(data);
}
function conflict() {
  return new CmsError("CRM fields changed. Reload before saving.", "CONFLICT", {
    reason: "STALE_REVISION",
  });
}
async function requireOwner(tx: StorageOps, site: string, type: OwnerType, id: string) {
  if (type === "quote" || type === "invoice" || type === "transaction") {
    await assertFeatureEnabled(site, ownerFeatures[type], tx);
  }
  const row = await tx.getDocument(ownerCollection(type), id);
  if (
    !row ||
    row.deletedAt ||
    row.doc.deletedAt ||
    row.doc.siteId !== site ||
    (type === "invoice" && row.doc.sourceLifecycle === "deleted")
  ) {
    throw new CmsError("CRM record not found.", "NOT_FOUND");
  }
  return row;
}

export async function getCustomFieldValues(
  site: string,
  input: z.output<typeof customFieldValueReadInput>,
) {
  const storage = await getStorage();
  assertStorage(storage);
  const owner = await requireOwner(storage, site, input.ownerType, input.ownerId);
  const fields: Array<{
    key: string;
    value: CustomFieldValue["value"];
    revision: number;
    addressSlot?: "primary" | "secondary";
  }> = [];
  let offset = 0;
  for (;;) {
    const page = await storage.queryDocuments({
      collections: [values],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "ownerType", value: input.ownerType, scalar: true },
        { field: "ownerId", value: input.ownerId, scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 100,
    });
    for (const row of page.items) {
      const saved = valueView(row.doc);
      fields.push({
        key: saved.fieldKey,
        value: saved.value,
        revision: saved.revision,
        ...(saved.addressSlot ? { addressSlot: saved.addressSlot } : null),
      });
    }
    if (page.items.length < 100) {
      break;
    }
    offset += page.items.length;
  }
  fields.sort(
    (a, b) =>
      (a.addressSlot ?? "").localeCompare(b.addressSlot ?? "") || a.key.localeCompare(b.key),
  );
  return { ownerRevision: ownerRevision(input.ownerType, owner.doc), fields };
}

export async function applyCustomFieldValues(
  tx: StorageOps,
  site: string,
  actor: string,
  type: OwnerType,
  id: string,
  changes: Array<CustomFieldChange>,
) {
  const now = new Date().toISOString();
  const seen = new Set<string>();
  const configCache = new Map<
    CustomFieldObjectType,
    { id: string; fields: Array<CustomFieldDefinition>; revision: number; changed: boolean }
  >();
  for (const change of changes) {
    const family: CustomFieldObjectType = change.addressSlot ? "address" : type;
    const identity = JSON.stringify([change.addressSlot ?? null, change.key]);
    if (seen.has(identity)) {
      throw new CmsError("Duplicate custom field.", "BAD_REQUEST");
    }
    seen.add(identity);
    let config = configCache.get(family);
    if (!config) {
      const configId = idFor(site, family);
      const record = await tx.getDocument(configs, configId);
      if (!record || record.deletedAt) {
        throw new CmsError("Custom field is unavailable.", "BAD_REQUEST");
      }
      const parsed = view(record.doc);
      config = { id: configId, fields: parsed.fields, revision: parsed.revision, changed: false };
      configCache.set(family, config);
    }
    const field = config.fields.find((f) => f.key === change.key && f.state === "active");
    if (!field) {
      throw new CmsError("Custom field is unavailable.", "BAD_REQUEST");
    }
    const key = valueId(site, type, id, change.addressSlot, change.key);
    const existing = await tx.getDocument(values, key);
    const prior = existing && !existing.deletedAt ? valueView(existing.doc) : undefined;
    if ((prior?.revision ?? 0) !== change.revision) {
      throw conflict();
    }
    let value: CustomFieldValue["value"];
    if (field.type === "autonumber") {
      if (change.value !== undefined) {
        throw new CmsError("Auto-number values are assigned by the server.", "BAD_REQUEST");
      }
      if (prior) {
        continue;
      }
      const settings = field.autoNumber!;
      if (settings.nextNumber >= Number.MAX_SAFE_INTEGER) {
        throw new CmsError("Auto-number range exhausted.", "CONFLICT");
      }
      value = settings.prefix + settings.nextNumber + settings.suffix;
      const collision = await tx.queryDocuments({
        collections: [values],
        where: [
          { field: "siteId", value: site, scalar: true },
          { field: "objectType", value: family, scalar: true },
          { field: "fieldKey", value: change.key, scalar: true },
          { field: "value", value, scalar: true },
        ],
        limit: 1,
      });
      if (collision.items.length) {
        throw new CmsError("Auto-number already exists. Advance the counter.", "CONFLICT");
      }
      settings.nextNumber++;
      config.changed = true;
    } else {
      value = change.value === null ? null : validateCustomFieldValue(field, change.value);
    }
    const saved = customFieldValueSchema.parse({
      siteId: site,
      objectType: family,
      ownerType: type,
      ownerId: id,
      ...(change.addressSlot ? { addressSlot: change.addressSlot } : null),
      fieldKey: change.key,
      value,
      revision: (prior?.revision ?? 0) + 1,
      createdAt: prior?.createdAt ?? now,
      updatedAt: now,
      createdBy: prior?.createdBy ?? actor,
      updatedBy: actor,
    });
    const doc = { ...saved, _revision: saved.revision, _updatedAt: now } as DocumentRecord["doc"];
    await tx.putDocument({ collection: values, id: key, doc, updatedAt: now }, index(key));
  }
  for (const config of configCache.values()) {
    if (!config.changed) {
      continue;
    }
    const current = await tx.getDocument(configs, config.id);
    if (!current) {
      throw conflict();
    }
    const doc = {
      ...current.doc,
      fields: config.fields,
      _revision: config.revision + 1,
      updatedAt: now,
      updatedBy: actor,
      _updatedAt: now,
    } as DocumentRecord["doc"];
    await tx.putDocument(
      { collection: configs, id: config.id, doc, updatedAt: now },
      index(config.id),
    );
  }
}

export async function updateCustomFieldValues(
  site: string,
  actor: string,
  input: z.output<typeof customFieldValueUpdateInput>,
) {
  const collection = ownerCollection(input.ownerType);
  const storage = await getStorage();
  assertStorage(storage);
  if (
    input.ownerType === "quote" ||
    input.ownerType === "invoice" ||
    input.ownerType === "transaction"
  ) {
    const type = input.ownerType;
    if (input.fields.some((field) => field.addressSlot)) {
      throw new CmsError("Address fields require a contact or company.", "BAD_REQUEST");
    }
    await storage.transaction(async (tx) => {
      await lockCustomCollections(tx, [
        collection,
        configs,
        values,
        featureControlsCollection.name,
      ]);
      const owner = await requireOwner(tx, site, type, input.ownerId);
      if (ownerRevision(type, owner.doc) !== input.ownerRevision) {
        throw conflict();
      }
      await applyCustomFieldValues(tx, site, actor, type, input.ownerId, input.fields);
    });
    return getCustomFieldValues(site, { ownerType: type, ownerId: input.ownerId });
  }
  return storage.transaction(async (tx) => {
    await lockCustomCollections(tx, [collection, configs, values]);
    const owner = await requireOwner(tx, site, input.ownerType, input.ownerId);
    if (ownerRevision(input.ownerType, owner.doc) !== input.ownerRevision) {
      throw conflict();
    }
    const edit = { id: input.ownerId, revision: input.ownerRevision };
    if (input.ownerType === "contact") {
      const { getContact, saveContact } = await import("./contacts.ts");
      const { id: _id, revision: _revision, ...details } = await getContact(input.ownerId, site);
      await saveContact(details, actor, edit, site, input.fields);
    } else if (input.ownerType === "company") {
      const { saveCompany } = await import("./companies.ts");
      await saveCompany(site, actor, {}, edit, input.fields);
    }
    return getCustomFieldValues(site, { ownerType: input.ownerType, ownerId: input.ownerId });
  });
}

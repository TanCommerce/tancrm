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
  type CustomFieldDefinition,
  type CustomFieldObjectType,
  type CustomFieldValue,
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
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly)
    throw new CmsError(
      "Custom fields require writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
}
export async function lockCustomCollections(tx: StorageOps, names: string[]) {
  if (!tx.lockCollection)
    throw new CmsError("Custom fields require collection locking.", "STORAGE_CAPABILITY_MISSING");
  for (const name of [...new Set(names)].sort()) await tx.lockCollection(name);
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
      if (typeof input !== "string" || !bytes(input, field.type === "text" ? 4096 : 32768)) break;
      return input;
    case "tel":
      if (typeof input !== "string" || !bytes(input.trim(), 64)) break;
      return input.trim();
    case "email": {
      const parsed = z
        .email()
        .max(254)
        .safeParse(typeof input === "string" ? input.trim().toLowerCase() : input);
      if (parsed.success) return parsed.data;
      break;
    }
    case "date":
      if (
        typeof input === "string" &&
        /^\d{4}-\d{2}-\d{2}$/.test(input) &&
        !Number.isNaN(Date.parse(input)) &&
        new Date(input).toISOString().slice(0, 10) === input
      )
        return input;
      break;
    case "select":
    case "radio":
      if (typeof input === "string" && field.options?.includes(input)) return input;
      break;
    case "checkbox":
      if (
        Array.isArray(input) &&
        new Set(input).size === input.length &&
        input.every((v) => typeof v === "string" && field.options?.includes(v))
      )
        return input as string[];
      break;
    case "numberint":
      if (typeof input === "number" && Number.isSafeInteger(input)) return input;
      break;
    case "price":
    case "numberfloat":
      if (
        typeof input === "string" &&
        /^-?(?:0|[1-9]\d*)(?:\.\d{1,8})?$/.test(input) &&
        input.replace(/[^0-9]/g, "").length <= 24
      )
        return input;
      break;
    case "autonumber":
      if (typeof input === "string" && /^[A-Za-z0-9_-]{1,144}$/.test(input)) return input;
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
    if (prior.revision !== input.revision)
      throw new CmsError("Custom field settings changed. Reload before saving.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    const fields = [...input.fields];
    for (const old of prior.fields) {
      const replacement = fields.find((f) => f.key === old.key);
      if (!replacement) fields.push({ ...old, state: "retired" });
      else if (old.autoNumber && !replacement.autoNumber)
        throw new CmsError("An auto-number field cannot change type.", "BAD_REQUEST");
      else if (
        old.autoNumber &&
        replacement.autoNumber &&
        replacement.autoNumber.nextNumber < old.autoNumber.nextNumber
      )
        throw new CmsError("Auto-number cannot decrease.", "BAD_REQUEST");
    }
    for (const f of fields) {
      if (reserved.has(f.key.toLowerCase()))
        throw new CmsError("Protected field key.", "BAD_REQUEST");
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
    if (!parsed.success) throw new CmsError("Invalid custom field configuration.", "BAD_REQUEST");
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
        if (!field) throw new CmsError("Custom field value has no definition.", "CONFLICT");
        validateCustomFieldValue(field, saved.value);
      }
      if (page.items.length < 100) break;
      offset += page.items.length;
    }
    const { revision, ...doc } = parsed.data;
    const persisted = { ...doc, _revision: revision, _updatedAt: now } as DocumentRecord["doc"];
    await tx.putDocument({ collection: configs, id, doc: persisted, updatedAt: now }, index(id));
    return view(persisted);
  });
}
export { customFieldValueSchema };

import { CmsError } from "@tanstack/cms-core";
import { commitDocument, getStorage, systemContext } from "@tanstack/cms-core/server";
import type { DocumentIndex, StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { assertFeatureEnabled } from "./feature-controls.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { contactCollection } from "./definition.ts";
import { contactView, assertNoContactWebhook } from "./contacts.ts";
import { deleteContactInTransaction } from "./contact-deletion.ts";
import { tagCollection, tagMembershipCollection } from "./contact-tag-model.ts";
import { applyMergedTags, mergeTagSnapshot } from "./contact-tags.ts";
import type { confirmMergeInput, mergePairInput } from "./contact-merge-model.ts";
import { contactMergeCollection } from "./contact-merge-model.ts";
import {
  companyCollection,
  companyAssociationCollection,
  companyAssociationDocumentSchema,
} from "./company-model.ts";
import { identityLinkCollection, portalGrantCollection } from "./incoming-model.ts";
import {
  customFieldConfigurationCollection,
  customFieldValueCollection,
  customFieldDefinitionSchema,
  customFieldValueSchema,
} from "./custom-field-model.ts";
import {
  applyCustomFieldValues,
  lockCustomCollections,
  validateCustomFieldValue,
} from "./custom-fields.ts";
import type { CustomFieldChange } from "./custom-fields.ts";

const collection = contactMergeCollection.name;
const index = (id: string): DocumentIndex => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const locks = [
  featureControlsCollection.name,
  collection,
  contactCollection.name,
  companyCollection.name,
  companyAssociationCollection.name,
  identityLinkCollection.name,
  portalGrantCollection.name,
  customFieldConfigurationCollection.name,
  customFieldValueCollection.name,
  tagCollection.name,
  tagMembershipCollection.name,
];
const addressFields = [
  "address1",
  "address2",
  "city",
  "county",
  "postcode",
  "country",
  "secondaryAddress1",
  "secondaryAddress2",
  "secondaryCity",
  "secondaryCounty",
  "secondaryPostcode",
  "secondaryCountry",
] as const;
const ordinaryFields = ["name", "email", "status", ...addressFields] as const;
const empty = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

async function rows(
  tx: StorageOps,
  name: string,
  where: NonNullable<Parameters<StorageOps["queryDocuments"]>[0]["where"]>,
) {
  const result: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [name],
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
async function activeContact(tx: StorageOps, site: string, id: string) {
  const record = await tx.getDocument(contactCollection.name, id);
  if (!record || record.deletedAt || record.doc.siteId !== site) {
    throw new CmsError("Contact not found.", "NOT_FOUND");
  }
  return record;
}
async function prepare(tx: StorageOps, site: string, input: z.output<typeof mergePairInput>) {
  if (input.primaryId === input.secondaryId) {
    throw new CmsError("Choose two different contacts.", "BAD_REQUEST");
  }
  const [primaryRecord, secondaryRecord] = await Promise.all([
    activeContact(tx, site, input.primaryId),
    activeContact(tx, site, input.secondaryId),
  ]);
  const primary = contactView(primaryRecord.id, primaryRecord.doc);
  const secondary = contactView(secondaryRecord.id, secondaryRecord.doc);
  const fields: Array<{
    field: string;
    action: "fill" | "retain";
    primary: unknown;
    secondary: unknown;
  }> = [];
  const updates: Record<string, string> = {};
  for (const field of ordinaryFields) {
    if (empty(secondary[field])) {
      continue;
    }
    const fill = empty(primary[field]);
    fields.push({
      field,
      action: fill ? "fill" : "retain",
      primary: primary[field] ?? null,
      secondary: secondary[field],
    });
    if (fill) {
      updates[field] = secondary[field]!;
    }
  }
  for (const field of ["aliases", "ownerId"] as const) {
    if (!empty(secondary[field])) {
      fields.push({
        field,
        action: "retain",
        primary: primary[field] ?? null,
        secondary: secondary[field],
      });
    }
  }
  const config = await rows(tx, customFieldConfigurationCollection.name, [
    { field: "siteId", value: site, scalar: true },
  ]);
  const definitions = new Map<string, Array<z.output<typeof customFieldDefinitionSchema>>>();
  for (const row of config) {
    if (row.doc.objectType !== "contact" && row.doc.objectType !== "address") {
      continue;
    }
    if (definitions.has(row.doc.objectType)) {
      throw new CmsError("Custom field configuration is conflicting.", "CONFLICT");
    }
    definitions.set(row.doc.objectType, z.array(customFieldDefinitionSchema).parse(row.doc.fields));
  }
  const valuesFor = async (id: string) =>
    (
      await rows(tx, customFieldValueCollection.name, [
        { field: "siteId", value: site, scalar: true },
        { field: "ownerType", value: "contact", scalar: true },
        { field: "ownerId", value: id, scalar: true },
      ])
    ).map(({ doc }) => {
      const { _revision, _updatedAt, published: _published, ...value } = doc;
      return customFieldValueSchema.parse(value);
    });
  const [primaryValues, secondaryValues] = await Promise.all([
    valuesFor(primary.id),
    valuesFor(secondary.id),
  ]);
  const customChanges: Array<CustomFieldChange> = [];
  for (const value of secondaryValues) {
    if (value.objectType !== "contact" && value.objectType !== "address") {
      continue;
    }
    const definition = definitions.get(value.objectType)?.find((f) => f.key === value.fieldKey);
    if (!definition || definition.visibility !== "visible" || empty(value.value)) {
      continue;
    }
    const existing = primaryValues.find(
      (v) =>
        v.objectType === value.objectType &&
        v.fieldKey === value.fieldKey &&
        v.addressSlot === value.addressSlot,
    );
    let fill =
      empty(existing?.value) && definition.state === "active" && definition.type !== "autonumber";
    if (fill) {
      try {
        validateCustomFieldValue(definition, value.value);
      } catch {
        fill = false;
      }
    }
    const field = "custom:" + (value.addressSlot ? value.addressSlot + ":" : "") + value.fieldKey;
    fields.push({
      field,
      action: fill ? "fill" : "retain",
      primary: existing?.value ?? null,
      secondary: value.value,
    });
    if (fill) {
      customChanges.push({
        key: value.fieldKey,
        value: value.value,
        revision: existing?.revision ?? 0,
        ...(value.addressSlot ? { addressSlot: value.addressSlot } : null),
      });
    }
  }
  const associationsFor = (id: string) =>
    rows(tx, companyAssociationCollection.name, [
      { field: "siteId", value: site, scalar: true },
      { field: "contactId", value: id, scalar: true },
      { field: "state", value: "active", scalar: true },
    ]);
  const [primaryLinks, secondaryLinks] = await Promise.all([
    associationsFor(primary.id),
    associationsFor(secondary.id),
  ]);
  if (secondaryLinks.length) {
    await assertFeatureEnabled(site, "b2bmode", tx);
  }
  const seen = new Set<string>();
  for (const row of primaryLinks) {
    const companyId = z.uuid().parse(row.doc.companyId);
    if (seen.has(companyId)) {
      throw new CmsError("Company relationships are conflicting.", "CONFLICT");
    }
    seen.add(companyId);
  }
  const companyIds = new Set<string>();
  for (const row of secondaryLinks) {
    const companyId = z.uuid().parse(row.doc.companyId);
    if (companyIds.has(companyId)) {
      throw new CmsError("Company relationships are conflicting.", "CONFLICT");
    }
    companyIds.add(companyId);
    const company = await tx.getDocument(companyCollection.name, companyId);
    if (!company || company.deletedAt || company.doc.siteId !== site) {
      throw new CmsError("Company relationship is unavailable.", "CONFLICT");
    }
  }
  const securityRows = await Promise.all(
    [identityLinkCollection.name, portalGrantCollection.name].map((name) =>
      rows(tx, name, [
        { field: "siteId", value: site, scalar: true },
        { field: "contactId", value: secondary.id, scalar: true },
        { field: "state", value: "active", scalar: true },
      ]),
    ),
  );
  const tagPlan = await mergeTagSnapshot(tx, site, primary.id, secondary.id);
  const snapshot = JSON.stringify([
    site,
    primary.id,
    primary.revision,
    secondary.id,
    secondary.revision,
    fields,
    customChanges,
    tagPlan,
    ...[primaryLinks, secondaryLinks, ...securityRows].map((list) =>
      list.map((row) => [row.id, row.doc._revision ?? 0]),
    ),
  ]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(snapshot));
  const previewHash = Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return {
    primaryRecord,
    secondaryRecord,
    primary,
    secondary,
    fields,
    updates,
    customChanges,
    primaryLinks,
    secondaryLinks,
    tagPlan,
    previewHash,
    sourceIdentityLinks: securityRows[0].length,
    sourcePortalGrants: securityRows[1].length,
  };
}
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Contact merging requires writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    await lockCustomCollections(tx, locks);
    return fn(tx);
  });
}
export async function previewContactMerge(site: string, input: z.output<typeof mergePairInput>) {
  return transaction(async (tx) => {
    const plan = await prepare(tx, site, input);
    return {
      ...input,
      primaryRevision: plan.primary.revision,
      secondaryRevision: plan.secondary.revision,
      fields: plan.fields,
      companyLinks: plan.secondaryLinks.length,
      sourceTags: plan.tagPlan.activeIds.length,
      previewHash: plan.previewHash,
      sourceIdentityLinks: plan.sourceIdentityLinks,
      sourcePortalGrants: plan.sourcePortalGrants,
      security: "revoke-source-access",
    };
  });
}
export async function getContactMergeReceipt(site: string, secondaryId: string) {
  const record = await (await getStorage()).getDocument(collection, secondaryId);
  if (!record || record.deletedAt || record.doc.siteId !== site) {
    throw new CmsError("Merge receipt not found.", "NOT_FOUND");
  }
  return z
    .object({
      primaryId: z.uuid(),
      secondaryId: z.uuid(),
      revision: z.int().positive(),
      mergedAt: z.iso.datetime({ offset: true }),
    })
    .parse(record.doc.receipt);
}
export async function confirmContactMerge(
  site: string,
  actor: string,
  input: z.output<typeof confirmMergeInput>,
) {
  assertNoContactWebhook();
  return transaction(async (tx) => {
    const prior = await tx.getDocument(collection, input.secondaryId);
    if (prior) {
      if (prior.doc.siteId !== site) {
        throw new CmsError("Contact not found.", "NOT_FOUND");
      }
      const receipt = prior.doc.receipt as Record<string, unknown>;
      if (
        receipt.primaryId !== input.primaryId ||
        receipt.primaryRevision !== input.primaryRevision ||
        receipt.secondaryRevision !== input.secondaryRevision ||
        receipt.previewHash !== input.previewHash
      ) {
        throw new CmsError("Contact was already merged.", "CONFLICT");
      }
      return {
        primaryId: input.primaryId,
        secondaryId: input.secondaryId,
        revision: receipt.revision,
        mergedAt: receipt.mergedAt,
        replayed: true,
      };
    }
    const plan = await prepare(tx, site, input);
    if (
      plan.primary.revision !== input.primaryRevision ||
      plan.secondary.revision !== input.secondaryRevision ||
      plan.previewHash !== input.previewHash
    ) {
      throw new CmsError("Contacts changed. Preview again.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    const now = new Date().toISOString();
    await applyMergedTags(tx, site, actor, input.primaryId, plan.tagPlan);
    const existingCompanies = new Map(plan.primaryLinks.map((row) => [row.doc.companyId, row.id]));
    const associations: Array<{ sourceId: string; primaryId: string; companyId: string }> = [];
    for (const row of plan.secondaryLinks) {
      const companyId = z.uuid().parse(row.doc.companyId);
      let id = existingCompanies.get(companyId);
      if (!id) {
        id = crypto.randomUUID();
        const doc = companyAssociationDocumentSchema.parse({
          siteId: site,
          contactId: input.primaryId,
          companyId,
          state: "active",
          createdAt: now,
          createdBy: actor,
        });
        await tx.putDocument(
          {
            collection: companyAssociationCollection.name,
            id,
            doc: { ...doc, _revision: 1, _updatedAt: now },
            updatedAt: now,
          },
          index(id),
        );
        existingCompanies.set(companyId, id);
      }
      associations.push({ sourceId: row.id, primaryId: id, companyId });
    }
    await deleteContactInTransaction(tx, site, actor, {
      id: input.secondaryId,
      revision: input.secondaryRevision,
    });
    if (plan.customChanges.length) {
      await applyCustomFieldValues(tx, site, actor, "contact", input.primaryId, plan.customChanges);
    }
    const { id: _id, revision: _revision, ...primary } = plan.primary;
    const details = Object.fromEntries(
      Object.entries(primary).filter(([, value]) => value !== undefined),
    );
    const doc = await commitDocument(
      contactCollection.name,
      input.primaryId,
      {
        ...details,
        ...plan.updates,
        siteId: site,
        ...(typeof plan.primaryRecord.doc.aliasSearch === "string"
          ? { aliasSearch: plan.primaryRecord.doc.aliasSearch }
          : null),
        published: false,
      },
      {
        actor,
        expectedRevision: input.primaryRevision,
        expectedPendingVersion: 0,
        ctx: systemContext("Authorized CRM contact merge"),
      },
    );
    const revision = z.int().positive().parse(doc._revision);
    const receipt = {
      ...input,
      revision,
      mergedAt: now,
      actor,
      fields: plan.fields.map(({ field, action }) => ({ field, action })),
      sourceSnapshot: plan.secondary,
      customSnapshot: plan.fields
        .filter((field) => field.field.startsWith("custom:"))
        .map(({ field, secondary }) => ({ field, value: secondary })),
      associations,
      sourceTagIds: plan.tagPlan.secondary.tagIds,
      customCopied: plan.customChanges.map(({ key, addressSlot }) => ({
        key,
        ...(addressSlot ? { addressSlot } : null),
      })),
    };
    await tx.putDocument(
      {
        collection,
        id: input.secondaryId,
        doc: {
          siteId: site,
          primaryId: input.primaryId,
          secondaryId: input.secondaryId,
          // Normalize to JSON before persistence, including omission of undefined fields.
          // eslint-disable-next-line unicorn/prefer-structured-clone
          receipt: z.json().parse(JSON.parse(JSON.stringify(receipt))),
          _revision: 1,
          _updatedAt: now,
        },
        updatedAt: now,
      },
      index(input.secondaryId),
    );
    return {
      primaryId: input.primaryId,
      secondaryId: input.secondaryId,
      revision,
      mergedAt: now,
      replayed: false,
    };
  });
}

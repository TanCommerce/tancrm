import { portalGrantCollection } from "./incoming-model.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import { revokePortalGrantsInTransaction, statusAllowed } from "./portal-policy-store.ts";
import { appendBusinessActivity, businessActivityCollection } from "./business-activity.ts";
import { CmsError, getCmsConfig } from "@tanstack/cms-core";
import { commitDocument, getStorage, systemContext } from "@tanstack/cms-core/server";
import type { StorageOps, WhereClause } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactListSort } from "./contact-list-model.ts";
import { contactCollection } from "./definition.ts";
import { statusKey, statusSettingsCollection } from "./status-model.ts";
import { getStatusSettings } from "./status-settings.ts";
import { applyCustomFieldValues, lockCustomCollections } from "./custom-fields.ts";
import type { CustomFieldChange } from "./custom-fields.ts";
import {
  customFieldConfigurationCollection,
  customFieldValueCollection,
} from "./custom-field-model.ts";

const collection = contactCollection.name;
const addressText = (max: number) => z.string().trim().max(max).optional();

const validContactEmail = z.string().trim().toLowerCase().max(254).pipe(z.email());

export const contactFields = {
  name: z.string().trim().min(1).max(160),
  email: z.union([validContactEmail, z.string().trim().length(0)]),
  status: statusKey,
  address1: addressText(200),
  address2: addressText(200),
  city: addressText(120),
  county: addressText(120),
  postcode: addressText(40),
  country: addressText(120),
  secondaryAddress1: addressText(200),
  secondaryAddress2: addressText(200),
  secondaryCity: addressText(120),
  secondaryCounty: addressText(120),
  secondaryPostcode: addressText(40),
  secondaryCountry: addressText(120),
};
const fields = z.object(contactFields);
export const contactAliases = z
  .array(validContactEmail)
  .max(50)
  .refine((aliases) => new Set(aliases).size === aliases.length, {
    message: "Aliases must be distinct.",
  });
const projection = fields.extend({
  id: z.uuid(),
  revision: z.int().positive(),
  aliases: contactAliases.optional(),
  ownerId: z.string().min(1).optional(),
  ownerAssignedAt: z.iso.datetime({ offset: true }).optional(),
  ownerAssignedBy: z.string().min(1).optional(),
});
type Details = z.output<typeof fields>;
const addressFieldNames = [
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
] as const satisfies ReadonlyArray<keyof Details>;

export function contactView(id: string, doc: Record<string, unknown>) {
  const result = projection.parse({
    ...doc,
    aliases: Array.isArray(doc.aliases) ? doc.aliases : undefined,
    ownerId: doc.ownerId || undefined,
    ownerAssignedAt: doc.ownerAssignedAt || undefined,
    ownerAssignedBy: doc.ownerAssignedBy || undefined,
    id,
    revision: doc._revision,
  });
  if (!result.aliases?.length) {
    delete result.aliases;
  }
  return result;
}
const view = contactView;

export async function getContact(id: string, siteId?: string) {
  const record = await (await getStorage()).getDocument(collection, id);
  if (!record || record.deletedAt || (record.doc.siteId && record.doc.siteId !== siteId)) {
    throw new CmsError("Contact not found.", "NOT_FOUND");
  }
  return view(record.id, record.doc);
}

export const searchInput = z.strictObject({
  query: z.string().trim().max(160).optional(),
  status: contactFields.status.optional(),
  sort: contactListSort.optional(),
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(100).default(25),
});

export async function searchContacts(
  { query, status, sort, offset, limit }: z.output<typeof searchInput>,
  siteId?: string,
) {
  if (status && !(await getStatusSettings(siteId)).statuses.some((s) => s.key === status)) {
    throw new CmsError("Unknown contact status.", "BAD_REQUEST");
  }
  const where: Array<WhereClause> = [];
  where.push({
    or: [
      ...(siteId ? [{ field: "siteId", value: siteId, scalar: true } as const] : []),
      { field: "siteId", value: "", scalar: true },
      { field: "siteId", op: "exists", value: false },
    ],
  });
  if (status) {
    where.push({ field: "status", value: status, scalar: true });
  }
  if (query) {
    where.push({
      or: [
        { field: "name", op: "contains", value: query },
        { field: "email", op: "contains", value: query },
        { field: "aliasSearch", op: "contains", value: query },
      ],
    });
  }
  const storage = await getStorage();
  const { items } = await storage.queryDocuments({
    collections: [collection],
    where,
    sort: sort ?? { field: "id", dir: "asc" },
    offset,
    limit: limit + 1,
  });
  return {
    items: items.slice(0, limit).map(({ id, doc }) => view(id, doc)),
    hasMore: items.length > limit,
  };
}

export function assertNoContactWebhook() {
  const unsafeHook = getCmsConfig().webhooks?.some(
    (hook) =>
      (!hook.collections || hook.collections.includes(collection)) &&
      (!hook.events ||
        hook.events.some((event) => event === "document.created" || event === "document.updated")),
  );
  if (unsafeHook) {
    throw new CmsError("Exclude CRM contacts from CMS webhooks before saving.", "NOT_CONFIGURED");
  }
}

/** Trusted host migration. The host must establish the correct site for each legacy ID. */
export async function bindLegacyContactToSite(
  siteId: string,
  id: string,
  revision: number,
  actor: string,
) {
  z.uuid().parse(id);
  z.int().positive().parse(revision);
  z.string().trim().min(1).max(128).parse(actor);
  if (!siteId || siteId !== siteId.trim() || new TextEncoder().encode(siteId).length > 255) {
    throw new CmsError("Invalid CRM site.", "BAD_REQUEST");
  }
  assertNoContactWebhook();
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Contact writes require writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    await lockCustomCollections(tx, [collection]);
    const current = await tx.getDocument(collection, id);
    if (!current || current.deletedAt) {
      throw new CmsError("Contact not found.", "NOT_FOUND");
    }
    if (current.doc.siteId || current.doc._revision !== revision) {
      throw new CmsError("Contact is already bound or changed.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    const { id: _id, revision: _revision, ...details } = view(id, current.doc);
    const doc = await commitDocument(
      collection,
      id,
      {
        ...Object.fromEntries(Object.entries(details).filter(([, value]) => value !== undefined)),
        siteId,
        published: false,
      },
      {
        actor,
        expectedRevision: revision,
        expectedPendingVersion: 0,
        ctx: systemContext("Trusted CRM site migration"),
      },
    );
    return view(id, doc);
  });
}

export async function saveContact(
  details: Omit<Details, "status"> & { status?: string },
  actor: string,
  edit?: { id: string; revision: number },
  siteId?: string,
  customFields?: Array<CustomFieldChange>,
  aliases?: Array<string>,
  allowEmailFree = false,
  transactionContext?: StorageOps,
) {
  assertNoContactWebhook();
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Contact writes require writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  const save = async (tx: StorageOps) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "Contact writes require collection locking.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    // Serialize the identity check with the commit, even if a host skipped a unique index.
    if (customFields && !siteId) {
      throw new CmsError("A CRM site is required for custom fields.", "NOT_CONFIGURED");
    }
    await lockCustomCollections(tx, [
      collection,
      businessActivityCollection.name,
      statusSettingsCollection.name,
      portalGrantCollection.name,
      portalPolicyCollection.name,
      ...(customFields
        ? [customFieldConfigurationCollection.name, customFieldValueCollection.name]
        : []),
    ]);
    const id = edit?.id ?? crypto.randomUUID();
    let current: Awaited<ReturnType<typeof tx.getDocument>> = null;
    if (edit) {
      current = await tx.getDocument(collection, id);
      if (!current || current.deletedAt || (current.doc.siteId && current.doc.siteId !== siteId)) {
        throw new CmsError("Contact not found.", "NOT_FOUND");
      }
      if (current.doc._revision !== edit.revision) {
        throw new CmsError("Contact changed. Reload before saving.", "CONFLICT", {
          reason: "STALE_REVISION",
        });
      }
    }
    if ((customFields || aliases !== undefined) && edit && current?.doc.siteId !== siteId) {
      throw new CmsError("Contact not found.", "NOT_FOUND");
    }
    if (!details.email && (!current || Boolean(current.doc.email)) && !allowEmailFree) {
      throw new CmsError("A primary email is required.", "VALIDATION_FAILED");
    }
    if (!details.email && (!siteId || (current && current.doc.siteId !== siteId))) {
      throw new CmsError("Bind the contact to a CRM site before removing its email.", "NOT_FOUND");
    }
    const settings = await getStatusSettings(siteId, tx);
    const status =
      details.status ??
      (typeof current?.doc.status === "string" ? current.doc.status : settings.defaultStatus);
    if (
      status !== current?.doc.status &&
      !settings.statuses.some((s) => s.key === status && s.active)
    ) {
      throw new CmsError("Choose an active contact status.", "BAD_REQUEST");
    }
    const nextDetails: Details = { ...details, status };
    if (edit && current) {
      for (const field of addressFieldNames) {
        if (nextDetails[field] === undefined && typeof current.doc[field] === "string") {
          nextDetails[field] = current.doc[field];
        }
      }
    }
    const nextAliases =
      aliases !== undefined
        ? contactAliases.parse(aliases)
        : Array.isArray(current?.doc.aliases)
          ? contactAliases.parse(current.doc.aliases)
          : [];
    if (nextAliases?.includes(details.email)) {
      throw new CmsError("Primary email and aliases must be distinct.", "VALIDATION_FAILED");
    }
    const addresses = [details.email, ...(nextAliases ?? [])].filter(Boolean);
    const matches = addresses.length
      ? await tx.queryDocuments({
          collections: [collection],
          includeDeleted: true,
          where: [
            { not: { field: "id", value: id, scalar: true } },
            {
              or: addresses.flatMap((email) => [
                { field: "email", value: email, scalar: true } as const,
                { field: "aliases", value: email } as const,
              ]),
            },
          ],
          limit: 1,
        })
      : { items: [] };
    if (matches.items.length) {
      throw new CmsError("A contact already uses this email.", "CONFLICT", {
        reason: "EMAIL_IN_USE",
      });
    }
    if (customFields && siteId) {
      await applyCustomFieldValues(tx, siteId, actor, "contact", id, customFields);
    }
    const doc = await commitDocument(
      collection,
      id,
      {
        ...nextDetails,
        ...(current
          ? Object.fromEntries(
              ["ownerId", "ownerAssignedAt", "ownerAssignedBy"]
                .filter((key) => typeof current.doc[key] === "string")
                .map((key) => [key, current.doc[key]]),
            )
          : null),
        aliases: nextAliases,
        aliasSearch: nextAliases.join(" "),

        ...(current?.doc.siteId
          ? { siteId: current.doc.siteId }
          : !edit && siteId
            ? { siteId }
            : {}),
        published: false,
      },
      {
        actor,
        expectedRevision: edit?.revision ?? 0,
        expectedPendingVersion: 0,
        ctx: systemContext("Authorized CRM staff save"),
      },
    );
    if (
      siteId &&
      edit &&
      current?.doc.status !== status &&
      !(await statusAllowed(tx, siteId, status))
    ) {
      await revokePortalGrantsInTransaction(tx, siteId, actor, (contactId) => contactId === id);
    }
    if (siteId && (!edit || current?.doc.status !== status)) {
      await appendBusinessActivity(tx, {
        siteId,
        target: { type: "contact", id },
        type: edit ? "contact-status-changed" : "contact-created",
        sourceId: id,
        revision: edit ? edit.revision + 1 : 1,
        actor,
        occurredAt: new Date().toISOString(),
      });
    }
    return view(id, doc);
  };
  return transactionContext ? save(transactionContext) : storage.transaction(save);
}

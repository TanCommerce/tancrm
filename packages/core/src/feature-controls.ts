import { portalGrantCollection } from "./incoming-model.ts";
import { revokePortalGrantsInTransaction } from "./portal-policy-store.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentIndex, StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import {
  bundledFeatures,
  featureControlsCollection,
  featureControlsInput,
  featureKey,
  implementedFeatures,
} from "./feature-controls-model.ts";
import type { FeatureKey } from "./feature-controls-model.ts";

const collection = featureControlsCollection.name;
const valuesSchema = z.partialRecord(featureKey, z.boolean());
const index = (id: string): DocumentIndex => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
async function siteKey(site: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(site));
  return (
    "features-" +
    Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
  );
}
function stored(doc: Record<string, unknown>, site: string) {
  if (doc.siteId !== site) {
    throw new CmsError("Feature controls unavailable.", "NOT_FOUND");
  }
  return {
    values: valuesSchema.parse(doc.values),
    revision: z.int().positive().parse(doc._revision),
  };
}
function view(values: Partial<Record<FeatureKey, boolean>>, revision: number) {
  return {
    revision,
    features: bundledFeatures.map(({ key, defaultEnabled }) => ({
      key,
      defaultEnabled,
      available: implementedFeatures.has(key),
      enabled: implementedFeatures.has(key) && (values[key] ?? defaultEnabled),
    })),
  };
}
export async function getFeatureControls(site: string, tx?: StorageOps) {
  const record = await (tx ?? (await getStorage())).getDocument(collection, await siteKey(site));
  if (!record || record.deletedAt) {
    return view({}, 0);
  }
  const current = stored(record.doc, site);
  return view(current.values, current.revision);
}
export async function assertFeatureEnabled(site: string, key: FeatureKey, tx?: StorageOps) {
  const controls = await getFeatureControls(site, tx);
  if (!controls.features.find((feature) => feature.key === key)?.enabled) {
    throw new CmsError("CRM feature is disabled.", "FORBIDDEN");
  }
}
export async function updateFeatureControls(
  site: string,
  actor: string,
  input: z.output<typeof featureControlsInput>,
) {
  const settings = featureControlsInput.parse(input);
  if (!implementedFeatures.has(settings.key)) {
    throw new CmsError("CRM feature is unavailable.", "CONFLICT");
  }
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Feature controls require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  const id = await siteKey(site);
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "Feature controls require collection locking.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const name of [
      collection,
      ...(settings.key === "portal" ? [portalGrantCollection.name] : []),
    ].sort()) {
      await tx.lockCollection(name);
    }
    const record = await tx.getDocument(collection, id);
    const current =
      record && !record.deletedAt ? stored(record.doc, site) : { values: {}, revision: 0 };
    if (current.revision !== settings.revision) {
      throw new CmsError("Feature controls changed. Reload before saving.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    const values = { ...current.values, [settings.key]: settings.enabled };
    const now = new Date().toISOString();
    await tx.putDocument(
      {
        collection,
        id,
        updatedAt: now,
        doc: {
          siteId: site,
          values,
          updatedBy: actor,
          _revision: current.revision + 1,
          _updatedAt: now,
        },
      },
      index(id),
    );
    if (settings.key === "portal" && !settings.enabled) {
      await revokePortalGrantsInTransaction(tx, site, actor, () => true);
    }
    return view(values, current.revision + 1);
  });
}

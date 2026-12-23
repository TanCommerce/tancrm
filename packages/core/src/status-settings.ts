import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentIndex, StorageOps } from "@tanstack/cms-core/storage";
import { defaultStatuses, statusSettingsCollection, statusSettingsInput } from "./status-model.ts";
import type { StatusSettings } from "./status-model.ts";

const collection = statusSettingsCollection.name;
const index = (id: string): DocumentIndex => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const defaults = (): StatusSettings => ({
  statuses: defaultStatuses.map((s) => ({ ...s })),
  defaultStatus: "lead",
  revision: 0,
  display: { columns: ["name", "email", "status"], sort: { field: "id", dir: "asc" } },
});
async function siteKey(site: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(site));
  return (
    "status-" + Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("")
  );
}
export async function getStatusSettings(site?: string, tx?: StorageOps): Promise<StatusSettings> {
  if (!site) {
    return defaults();
  }
  const record = await (tx ?? (await getStorage())).getDocument(collection, await siteKey(site));
  if (!record || record.deletedAt) {
    return defaults();
  }
  if (record.doc.siteId !== site) {
    throw new CmsError("Status settings unavailable.", "NOT_FOUND");
  }
  const settings = record.doc.settings as Record<string, unknown>;
  const parsed = statusSettingsInput.parse({ ...settings, revision: record.doc._revision });
  return { ...parsed, display: parsed.display ?? defaults().display };
}
export async function saveStatusSettings(site: string, actor: string, input: StatusSettings) {
  const settings = statusSettingsInput.parse(input);
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Status settings require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  const id = await siteKey(site);
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "Status settings require collection locking.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    await tx.lockCollection(collection);
    const current = await getStatusSettings(site, tx);
    if (current.revision !== settings.revision) {
      throw new CmsError("Status settings changed. Reload before saving.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    if (current.statuses.some((old) => !settings.statuses.some((s) => s.key === old.key))) {
      throw new CmsError("Retire existing statuses instead of removing them.", "VALIDATION_FAILED");
    }
    const now = new Date().toISOString();
    const next = {
      statuses: settings.statuses,
      defaultStatus: settings.defaultStatus,
      display: settings.display ?? current.display ?? defaults().display!,
    };
    await tx.putDocument(
      {
        collection,
        id,
        updatedAt: now,
        doc: {
          siteId: site,
          settings: next,
          updatedBy: actor,
          _revision: current.revision + 1,
          _updatedAt: now,
        },
      },
      index(id),
    );
    return { ...next, revision: current.revision + 1 };
  });
}

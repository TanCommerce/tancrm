import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentIndex } from "@tanstack/cms-core/storage";
import type { z } from "zod";
import { getStatusSettings } from "./status-settings.ts";
import {
  contactListPreferencesCollection,
  contactListPreferencesInput,
} from "./contact-list-model.ts";

const collection = contactListPreferencesCollection.name;
const defaults = () => ({
  columns: ["name", "email", "status"] as Array<"name" | "email" | "status">,
  sort: { field: "id" as const, dir: "asc" as const },
  revision: 0,
});
async function preferenceId(siteId: string, actor: string) {
  const bytes = new TextEncoder().encode(JSON.stringify([siteId, actor]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return (
    "prefs-" +
    Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("")
  );
}
function view(doc: Record<string, unknown>, siteId: string, actor: string) {
  if (doc.siteId !== siteId || doc.actorId !== actor) {
    throw new CmsError("Preferences unavailable.", "NOT_FOUND");
  }
  return contactListPreferencesInput.parse({
    columns: doc.columns,
    sort: doc.sort,
    revision: doc._revision,
  });
}
const index = (id: string): DocumentIndex => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
export async function getContactListPreferences(siteId: string, actor: string) {
  const record = await (
    await getStorage()
  ).getDocument(collection, await preferenceId(siteId, actor));
  if (record && !record.deletedAt) {
    return view(record.doc, siteId, actor);
  }
  const display = (await getStatusSettings(siteId)).display;
  return display ? { ...display, revision: 0 } : defaults();
}
export async function saveContactListPreferences(
  siteId: string,
  actor: string,
  input: z.output<typeof contactListPreferencesInput>,
) {
  const settings = contactListPreferencesInput.parse(input);
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "List preferences require writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  const id = await preferenceId(siteId, actor);
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "List preferences require collection locking.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    await tx.lockCollection(collection);
    const current = await tx.getDocument(collection, id);
    const revision = current && !current.deletedAt ? view(current.doc, siteId, actor).revision : 0;
    if (revision !== settings.revision) {
      throw new CmsError("Preferences changed. Reload before saving.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    const now = new Date().toISOString();
    const doc = { ...settings, siteId, actorId: actor, _revision: revision + 1, _updatedAt: now };
    await tx.putDocument({ collection, id, doc, updatedAt: now }, index(id));
    return view(doc, siteId, actor);
  });
}

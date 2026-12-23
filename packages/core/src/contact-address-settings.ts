import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentIndex, DocumentRecord } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactAddressSettingsCollection } from "./definition.ts";

const collection = contactAddressSettingsCollection.name;
const settingsId = "site-settings";
const actorId = z.string().trim().min(1).max(128);
const storedSettingsSchema = z.strictObject({
  secondAddressEnabled: z.boolean(),
  secondAddressLabel: z.string().trim().min(1).max(80),
  updatedAt: z.iso.datetime({ offset: true }),
  updatedBy: actorId,
});

export const updateContactAddressSettingsInput = z.strictObject({
  secondAddressEnabled: z.boolean(),
  secondAddressLabel: z.string().trim().min(1).max(80),
  revision: z.int().nonnegative(),
});

export type ContactAddressSettings = {
  secondAddressEnabled: boolean;
  secondAddressLabel: string;
  revision: number;
};

const defaults: ContactAddressSettings = {
  secondAddressEnabled: true,
  secondAddressLabel: "Second Address",
  revision: 0,
};

function privateIndex(id: string): DocumentIndex {
  return {
    published: false,
    locale: "en",
    slug: null,
    title: id,
    publishAt: null,
    unpublishAt: null,
    deletedAt: null,
  };
}

function settingsView(doc: Record<string, unknown>, revision: number): ContactAddressSettings {
  const settings = storedSettingsSchema.parse({
    secondAddressEnabled: doc.secondAddressEnabled,
    secondAddressLabel: doc.secondAddressLabel,
    updatedAt: doc.updatedAt,
    updatedBy: doc.updatedBy,
  });
  return {
    secondAddressEnabled: settings.secondAddressEnabled,
    secondAddressLabel: settings.secondAddressLabel,
    revision,
  };
}

function assertStorage(storage: Awaited<ReturnType<typeof getStorage>>) {
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Contact address settings require writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
}

export async function getContactAddressSettings() {
  const record = await (await getStorage()).getDocument(collection, settingsId);
  if (!record || record.deletedAt) {
    return defaults;
  }
  return settingsView(
    record.doc,
    typeof record.doc._revision === "number" ? record.doc._revision : 0,
  );
}

export async function saveContactAddressSettings(
  input: z.output<typeof updateContactAddressSettingsInput>,
  actor: string,
) {
  const settings = updateContactAddressSettingsInput.parse(input);
  const storage = await getStorage();
  assertStorage(storage);
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "Contact address settings require collection locking.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    await tx.lockCollection(collection);
    const current = await tx.getDocument(collection, settingsId);
    const currentRevision = current && !current.deletedAt ? Number(current.doc._revision ?? 0) : 0;
    if (currentRevision !== settings.revision) {
      throw new CmsError("Contact address settings changed. Reload before saving.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }

    const now = new Date().toISOString();
    const doc = storedSettingsSchema.parse({
      secondAddressEnabled: settings.secondAddressEnabled,
      secondAddressLabel: settings.secondAddressLabel,
      updatedAt: now,
      updatedBy: actor,
    });
    const nextRevision = currentRevision + 1;
    const persisted = { ...doc, _revision: nextRevision, _updatedAt: now } as DocumentRecord["doc"];
    await tx.putDocument(
      { collection, id: settingsId, doc: persisted, updatedAt: now },
      privateIndex(settingsId),
    );
    return settingsView(persisted, nextRevision);
  });
}

import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentIndex, IndexedDocumentRecord, StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { assertNoContactWebhook, contactView } from "./contacts.ts";
import {
  installationMigrationCollection,
  migrationActor,
  migrationBindings,
  migrationFingerprint,
} from "./installation-migration-model.ts";

const collection = installationMigrationCollection.name;
const markerId = "installation-version";
const markerSchema = z.object({
  version: z.union([z.literal(0), z.literal(1)]),
  fingerprint: migrationFingerprint,
  generation: z.int().nonnegative(),
});
const entrySchema = z.object({
  id: z.uuid(),
  siteId: z.string(),
  appliedRevision: z.int().positive(),
  appliedDigest: migrationFingerprint,
  before: z.record(z.string(), z.json()),
  locale: z.string(),
  title: z.string(),
});
const journalSchema = z.object({
  fingerprint: migrationFingerprint,
  bindings: migrationBindings,
  entries: z.array(entrySchema),
  state: z.enum(["applied", "restored"]),
  appliedBy: migrationActor,
  appliedAt: z.iso.datetime(),
  restoredBy: migrationActor.optional(),
  restoredAt: z.iso.datetime().optional(),
});
type Bindings = z.output<typeof migrationBindings>;
type Entry = z.output<typeof entrySchema>;
const privateIndex = (title: string): DocumentIndex => ({
  published: false,
  locale: "en",
  slug: null,
  title,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const canonical = (bindings: Bindings) => [...bindings].sort((a, b) => a.id.localeCompare(b.id));
async function digest(value: unknown) {
  const stable = (item: unknown): unknown => {
    if (Array.isArray(item)) {
      return item.map(stable);
    }
    if (item && typeof item === "object") {
      return Object.fromEntries(
        Object.entries(item)
          .sort(([a], [b]) => a.localeCompare(b))
          .map(([key, val]) => [key, stable(val)]),
      );
    }
    return item;
  };
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(stable(value))),
  );
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
async function transact<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Installation migrations require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Migration locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [contactCollection.name, collection].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function marker(tx: StorageOps) {
  const record = await tx.getDocument(collection, markerId);
  return record
    ? markerSchema.parse(record.doc.payload)
    : { version: 0 as const, fingerprint: undefined, generation: 0 };
}
async function journal(tx: StorageOps, fingerprint: string) {
  const record = await tx.getDocument(collection, "migration-" + fingerprint);
  if (!record) {
    throw new CmsError("Migration journal unavailable.", "NOT_FOUND");
  }
  return journalSchema.parse(record.doc.payload);
}
async function prepare(tx: StorageOps, bindings: Bindings) {
  const version = await marker(tx);
  if (version.version !== 0) {
    throw new CmsError("Installation is already upgraded.", "CONFLICT");
  }
  const unbound: Array<IndexedDocumentRecord> = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [contactCollection.name],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    for (const row of page.items) {
      if (row.doc.siteId === undefined || row.doc.siteId === null || row.doc.siteId === "") {
        unbound.push(row);
      }
    }
    if (page.items.length < 1000) {
      break;
    }
  }
  const sorted = canonical(bindings);
  if (sorted.length !== unbound.length) {
    throw new CmsError("Provide ownership for every unbound contact.", "CONFLICT");
  }
  const byId = new Map(unbound.map((row) => [row.id, row]));
  const records = sorted.map((binding) => {
    const row = byId.get(binding.id);
    if (
      !row ||
      row.doc._revision !== binding.revision ||
      row.doc.published ||
      row.published ||
      row.slug ||
      row.publishAt ||
      row.unpublishAt
    ) {
      throw new CmsError("A legacy contact changed or is unavailable.", "CONFLICT");
    }
    contactView(row.id, row.doc);
    return row;
  });
  for (const row of records) {
    if ((await tx.maxRevision(contactCollection.name, row.id)) !== row.doc._revision) {
      throw new CmsError("Legacy contact revision history is inconsistent.", "CONFLICT");
    }
  }
  const fingerprint = await digest([
    version.generation,
    sorted,
    records.map((r) => [r.id, r.doc, r.locale, r.title]),
  ]);
  return { sorted, records, fingerprint };
}
export async function previewInstallationMigration(input: Bindings) {
  const bindings = migrationBindings.parse(input);
  return transact(async (tx) => {
    const plan = await prepare(tx, bindings);
    return { version: 0, count: plan.records.length, fingerprint: plan.fingerprint };
  });
}
export async function applyInstallationMigration(input: {
  bindings: Bindings;
  fingerprint: string;
  actor: string;
}) {
  const bindings = migrationBindings.parse(input.bindings);
  const fingerprint = migrationFingerprint.parse(input.fingerprint);
  const actor = migrationActor.parse(input.actor);
  assertNoContactWebhook();
  return transact(async (tx) => {
    const current = await marker(tx);
    if (current.version === 1) {
      if (current.fingerprint !== fingerprint) {
        throw new CmsError("A different migration is installed.", "CONFLICT");
      }
      const prior = await journal(tx, fingerprint);
      if (JSON.stringify(canonical(prior.bindings)) !== JSON.stringify(canonical(bindings))) {
        throw new CmsError("Migration ownership changed.", "CONFLICT");
      }
      return { version: 1, count: prior.entries.length, replayed: true };
    }
    const plan = await prepare(tx, bindings);
    if (plan.fingerprint !== fingerprint) {
      throw new CmsError("Migration preview changed.", "CONFLICT");
    }
    const now = new Date().toISOString();
    const entries: Array<Entry> = [];
    for (let i = 0; i < plan.records.length; i++) {
      const row = plan.records[i]!;
      const binding = plan.sorted[i]!;
      const revision = binding.revision + 1;
      const aliases = Array.isArray(row.doc.aliases)
        ? row.doc.aliases.filter((a) => typeof a === "string")
        : [];
      const nextDoc = {
        ...row.doc,
        siteId: binding.siteId,
        aliasSearch: aliases.join(" "),
        _revision: revision,
        _updatedAt: now,
      };
      entries.push({
        id: row.id,
        siteId: binding.siteId,
        appliedRevision: revision,
        appliedDigest: await digest(nextDoc),
        before: z.record(z.string(), z.json()).parse(row.doc),
        locale: row.locale,
        title: row.title,
      });
      await tx.putDocument(
        {
          collection: contactCollection.name,
          id: row.id,
          updatedAt: now,
          doc: nextDoc,
        },
        { ...privateIndex(row.title), locale: row.locale },
      );
      await tx.insertRevision({
        id: crypto.randomUUID(),
        collection: contactCollection.name,
        docId: row.id,
        revision,
        doc: nextDoc,
        actor,
        summary: "Bound contact to CRM site",
        createdAt: now,
      });
    }
    const payload = z.json().parse({
      fingerprint,
      bindings: plan.sorted,
      entries,
      state: "applied",
      appliedBy: actor,
      appliedAt: now,
    });
    await tx.putDocument(
      {
        collection,
        id: "migration-" + fingerprint,
        updatedAt: now,
        doc: { kind: "journal", payload },
      },
      privateIndex("Migration journal"),
    );
    await tx.putDocument(
      {
        collection,
        id: markerId,
        updatedAt: now,
        doc: {
          kind: "version",
          payload: { version: 1, fingerprint, generation: current.generation + 1 },
        },
      },
      privateIndex("Installation version"),
    );
    return { version: 1, count: entries.length, replayed: false };
  });
}
export async function restoreInstallationMigration(input: { fingerprint: string; actor: string }) {
  const fingerprint = migrationFingerprint.parse(input.fingerprint);
  const actor = migrationActor.parse(input.actor);
  assertNoContactWebhook();
  return transact(async (tx) => {
    const current = await marker(tx);
    if (current.fingerprint !== fingerprint) {
      throw new CmsError("Migration version changed.", "CONFLICT");
    }
    const prior = await journal(tx, fingerprint);
    if (current.version === 0 && prior.state === "restored") {
      return { version: 0, count: prior.entries.length, replayed: true };
    }
    if (current.version !== 1 || prior.state !== "applied") {
      throw new CmsError("Migration cannot be restored.", "CONFLICT");
    }
    for (const entry of prior.entries) {
      const row = await tx.getDocument(contactCollection.name, entry.id);
      if (
        !row ||
        row.deletedAt ||
        row.doc.siteId !== entry.siteId ||
        row.doc._revision !== entry.appliedRevision ||
        (await tx.maxRevision(contactCollection.name, entry.id)) !== entry.appliedRevision ||
        (await digest(row.doc)) !== entry.appliedDigest
      ) {
        throw new CmsError("A migrated contact changed. Restore was stopped.", "CONFLICT");
      }
    }
    const now = new Date().toISOString();
    for (const entry of prior.entries) {
      const restoredDoc = {
        ...entry.before,
        _revision: entry.appliedRevision + 1,
        _updatedAt: now,
      };
      await tx.putDocument(
        {
          collection: contactCollection.name,
          id: entry.id,
          updatedAt: now,
          doc: restoredDoc,
        },
        { ...privateIndex(entry.title), locale: entry.locale },
      );
      await tx.insertRevision({
        id: crypto.randomUUID(),
        collection: contactCollection.name,
        docId: entry.id,
        revision: entry.appliedRevision + 1,
        doc: restoredDoc,
        actor,
        summary: "Restored CRM site binding",
        createdAt: now,
      });
    }
    const journalRecord = await tx.getDocument(collection, "migration-" + fingerprint);
    if (!journalRecord) {
      throw new CmsError("Migration journal unavailable.", "NOT_FOUND");
    }
    await tx.putDocument(
      {
        collection,
        id: journalRecord.id,
        updatedAt: now,
        doc: {
          kind: "journal",
          payload: z
            .json()
            .parse({ ...prior, state: "restored", restoredBy: actor, restoredAt: now }),
        },
      },
      privateIndex("Migration journal"),
    );
    await tx.putDocument(
      {
        collection,
        id: markerId,
        updatedAt: now,
        doc: {
          kind: "version",
          payload: { version: 0, fingerprint, generation: current.generation + 1 },
        },
      },
      privateIndex("Installation version"),
    );
    return { version: 0, count: prior.entries.length, replayed: false };
  });
}

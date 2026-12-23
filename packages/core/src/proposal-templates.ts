import { assertFeatureEnabled } from "./feature-controls.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import {
  proposalTemplateCollection,
  proposalTemplateRevision,
  proposalTemplateSave,
} from "./proposal-template-model.ts";

const collection = proposalTemplateCollection.name;
const conflict = () => new CmsError("Proposal template changed or needs review.", "CONFLICT");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
async function transaction<T>(site: string, fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Proposal templates require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Proposal template locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [collection, featureControlsCollection.name].sort()) {
      await tx.lockCollection(name);
    }
    await assertFeatureEnabled(site, "quotebuilder", tx);
    return fn(tx);
  });
}
async function templateId(site: string, key: string) {
  const hash = new Uint8Array(
    await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(JSON.stringify(["proposal-template", site, key])),
    ),
  );
  const bytes = hash.slice(0, 16);
  bytes[6] = (bytes[6]! & 15) | 128;
  bytes[8] = (bytes[8]! & 63) | 128;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return [
    hex.slice(0, 8),
    hex.slice(8, 12),
    hex.slice(12, 16),
    hex.slice(16, 20),
    hex.slice(20),
  ].join("-");
}
async function revisions(tx: StorageOps, site: string, id?: string) {
  const records: Array<z.output<typeof proposalTemplateRevision>> = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [
        { field: "siteId", value: site, scalar: true },
        ...(id ? [{ field: "templateId", value: id, scalar: true } as const] : []),
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    records.push(...page.items.map((row) => proposalTemplateRevision.parse(row.doc)));
    if (page.items.length < 1000) {
      break;
    }
  }
  return records;
}
function history(records: Array<z.output<typeof proposalTemplateRevision>>) {
  const sorted = [...records].sort((a, b) => a.revision - b.revision);
  if (sorted.some((record, index) => record.revision !== index + 1)) {
    throw conflict();
  }
  return sorted;
}
function view(record: z.output<typeof proposalTemplateRevision>) {
  return { id: record.templateId, revision: record.revision, template: record.template };
}
async function append(
  tx: StorageOps,
  site: string,
  actor: string,
  id: string,
  revision: number,
  template: z.output<typeof proposalTemplateRevision>["template"],
) {
  const now = new Date().toISOString();
  const record = proposalTemplateRevision.parse({
    siteId: site,
    actor,
    templateId: id,
    revision,
    template,
    recordedAt: now,
  });
  const rowId = crypto.randomUUID();
  await tx.putDocument({ collection, id: rowId, doc: record, updatedAt: now }, index(rowId));
  return view(record);
}
export async function initializeProposalTemplate(site: string, actor: string) {
  const id = await templateId(site, "default");
  return transaction(site, async (tx) => {
    const existing = history(await revisions(tx, site, id)).at(-1);
    if (existing) {
      return view(existing);
    }
    return append(tx, site, actor, id, 1, {
      title: "Website project example",
      content: "Project scope\nDescribe the deliverables, milestones and acceptance criteria.",
      notes: "",
      currency: "USD",
      valueMinor: 50000,
      state: "active",
    });
  });
}
export async function listProposalTemplates(site: string) {
  return transaction(site, async (tx) => {
    const groups = new Map<string, Array<z.output<typeof proposalTemplateRevision>>>();
    for (const record of await revisions(tx, site)) {
      const group = groups.get(record.templateId) ?? [];
      group.push(record);
      groups.set(record.templateId, group);
    }
    const items = [...groups.values()].map((group) => view(history(group).at(-1)!));
    items.sort(
      (a, b) => a.template.title.localeCompare(b.template.title) || a.id.localeCompare(b.id),
    );
    return { items };
  });
}
export async function getProposalTemplate(site: string, id: string, revision?: number) {
  z.uuid().parse(id);
  if (revision !== undefined) {
    z.int().positive().parse(revision);
  }
  return transaction(site, async (tx) => {
    const records = history(await revisions(tx, site, id));
    const record =
      revision === undefined ? records.at(-1) : records.find((r) => r.revision === revision);
    if (!record) {
      throw new CmsError("Proposal template not found.", "NOT_FOUND");
    }
    return view(record);
  });
}
export async function saveProposalTemplate(site: string, actor: string, input: unknown) {
  const data = proposalTemplateSave.parse(input);
  const id = "id" in data ? data.id : await templateId(site, "new:" + data.key);
  return transaction(site, async (tx) => {
    const records = history(await revisions(tx, site, id));
    const current = records.at(-1);
    if ("id" in data && !current) {
      throw new CmsError("Proposal template not found.", "NOT_FOUND");
    }
    if (
      current?.revision === data.revision + 1 &&
      current.actor === actor &&
      JSON.stringify(current.template) === JSON.stringify(data.template)
    ) {
      return view(current);
    }
    if ((current?.revision ?? 0) !== data.revision) {
      throw conflict();
    }
    return append(tx, site, actor, id, data.revision + 1, data.template);
  });
}

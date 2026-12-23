import { assertFeatureEnabled } from "./feature-controls.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { calculateInvoice } from "./invoice-calculation.ts";
import {
  proposalCollection,
  proposalDraftDocument,
  proposalDraftInput,
} from "./proposal-draft-model.ts";
import { proposalTemplateCollection, proposalTemplateRevision } from "./proposal-template-model.ts";

const collection = proposalCollection.name;
const conflict = () => new CmsError("Proposal changed or needs review.", "CONFLICT");
const missing = () => new CmsError("Proposal or contact not found.", "NOT_FOUND");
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
      "Proposals require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Proposal locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      collection,
      proposalTemplateCollection.name,
      featureControlsCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    await assertFeatureEnabled(site, "quotebuilder", tx);
    return fn(tx);
  });
}
async function requireContact(tx: StorageOps, site: string, id: string) {
  const row = await tx.getDocument(contactCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site || row.doc.deletedAt) {
    throw missing();
  }
}
async function hash(value: unknown) {
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(value)),
  );
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) {
    return "[" + value.map(canonical).join(",") + "]";
  }
  if (value && typeof value === "object") {
    return (
      "{" +
      Object.entries(value)
        .sort(([a], [b]) => a.localeCompare(b))
        .map(([key, item]) => JSON.stringify(key) + ":" + canonical(item))
        .join(",") +
      "}"
    );
  }
  return JSON.stringify(value);
}
export function proposalView(id: string, raw: Record<string, unknown>) {
  const doc = proposalDraftDocument.parse(raw);
  const total = calculateInvoice(doc.pricing);
  if (canonical(total) !== canonical(doc.total)) {
    throw conflict();
  }
  return {
    id,
    revision: doc._revision,
    contactId: doc.contactId,
    state: doc.state,
    ...(doc.number ? { number: doc.number } : null),
    ...(doc.issuedAt ? { issuedAt: doc.issuedAt } : null),
    ...(doc.acceptedAt ? { acceptedAt: doc.acceptedAt } : null),
    title: doc.title,
    content: doc.content,
    pricing: doc.pricing,
    total,
    ...(doc.template ? { template: doc.template } : null),
  };
}
async function templateAt(tx: StorageOps, site: string, ref: { id: string; revision: number }) {
  const records: Array<z.output<typeof proposalTemplateRevision>> = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [proposalTemplateCollection.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "templateId", value: ref.id, scalar: true },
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
  records.sort((a, b) => a.revision - b.revision);
  if (records.some((r, i) => r.revision !== i + 1)) {
    throw conflict();
  }
  const current = records.at(-1);
  if (!current || current.revision !== ref.revision || current.template.state !== "active") {
    throw conflict();
  }
  return current.template;
}
export async function getProposalDraft(site: string, id: string, requirePdf = false) {
  z.uuid().parse(id);
  return transaction(site, async (tx) => {
    if (requirePdf) {
      await assertFeatureEnabled(site, "pdfinv", tx);
    }
    const row = await tx.getDocument(collection, id);
    if (!row || row.deletedAt || row.doc.siteId !== site) {
      throw missing();
    }
    const doc = proposalDraftDocument.parse(row.doc);
    await requireContact(tx, site, doc.contactId);
    return proposalView(id, row.doc);
  });
}
export async function listProposalDrafts(
  site: string,
  contactId: string,
  page: { offset?: number; limit?: number } = {},
) {
  z.uuid().parse(contactId);
  const offset = z
    .int()
    .min(0)
    .max(1_000_000)
    .parse(page.offset ?? 0);
  const limit = z
    .int()
    .min(1)
    .max(100)
    .parse(page.limit ?? 25);
  return transaction(site, async (tx) => {
    await requireContact(tx, site, contactId);
    const rows = await tx.queryDocuments({
      collections: [collection],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "contactId", value: contactId, scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: limit + 1,
    });
    return {
      items: rows.items.slice(0, limit).map((row) => proposalView(row.id, row.doc)),
      hasMore: rows.items.length > limit,
    };
  });
}
export function previewProposalPricing(input: unknown) {
  try {
    return calculateInvoice(input);
  } catch {
    throw new CmsError("Proposal pricing is invalid.", "BAD_REQUEST");
  }
}
export async function saveProposalDraft(site: string, actor: string, input: unknown) {
  const data = proposalDraftInput.parse(input);
  const total = previewProposalPricing(data.pricing);
  const createHash = "key" in data ? await hash({ actor, ...data }) : undefined;
  return transaction(site, async (tx) => {
    let id: string;
    let current: z.output<typeof proposalDraftDocument> | undefined;
    if ("key" in data) {
      const matches = await tx.queryDocuments({
        collections: [collection],
        where: [
          { field: "siteId", value: site, scalar: true },
          { field: "createKey", value: data.key, scalar: true },
        ],
        limit: 2,
      });
      if (matches.items.length > 1) {
        throw conflict();
      }
      if (matches.items[0]) {
        const row = matches.items[0];
        const prior = proposalDraftDocument.parse(row.doc);
        if (prior.createHash !== createHash) {
          throw conflict();
        }
        await requireContact(tx, site, prior.contactId);
        return proposalView(row.id, row.doc);
      }
      id = crypto.randomUUID();
      await requireContact(tx, site, data.contactId);
    } else {
      id = data.id;
      const row = await tx.getDocument(collection, id);
      if (!row || row.deletedAt || row.doc.siteId !== site) {
        throw missing();
      }
      current = proposalDraftDocument.parse(row.doc);
      if (current._revision !== data.revision || current.state !== "draft") {
        throw conflict();
      }
      await requireContact(tx, site, current.contactId);
    }
    const template =
      "key" in data && data.template ? await templateAt(tx, site, data.template) : undefined;
    const title = data.title ?? template?.title;
    const content = data.content ?? template?.content;
    if (!title || !content) {
      throw new CmsError("Proposal title and content are required.", "BAD_REQUEST");
    }
    const now = new Date().toISOString();
    const revision = (current?._revision ?? 0) + 1;
    const doc = proposalDraftDocument.parse({
      siteId: site,
      contactId: current?.contactId ?? ("contactId" in data ? data.contactId : undefined),
      createKey: current?.createKey ?? ("key" in data ? data.key : undefined),
      createHash: current?.createHash ?? createHash,
      ...(current?.template
        ? { template: current.template }
        : "key" in data && data.template
          ? { template: data.template }
          : {}),
      title,
      content,
      pricing: data.pricing,
      total,
      state: "draft",
      createdBy: current?.createdBy ?? actor,
      updatedBy: actor,
      createdAt: current?.createdAt ?? now,
      updatedAt: now,
      _revision: revision,
    });
    await tx.putDocument(
      { collection, id, doc: z.record(z.string(), z.json()).parse(doc), updatedAt: now },
      index(id),
    );
    await tx.insertRevision({
      id: crypto.randomUUID(),
      collection,
      docId: id,
      revision,
      doc: z.record(z.string(), z.json()).parse(doc),
      actor,
      summary: "Saved private proposal draft",
      createdAt: now,
    });
    return proposalView(id, doc);
  });
}

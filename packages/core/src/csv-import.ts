import { createHash } from "node:crypto";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { saveContact, contactFields } from "./contacts.ts";
import { businessActivityCollection } from "./business-activity-model.ts";
import { statusSettingsCollection } from "./status-model.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import { activityCollection, identityLinkCollection, incomingCollection, portalGrantCollection, type SourceContext } from "./incoming-model.ts";
import { acceptIncoming, createIdentityLink, resolveIncoming, revokeIdentityLink } from "./incoming.ts";
import { csvSourceInput, csvRowCollection, csvSourceCollection } from "./csv-import-model.ts";

export const csvRowInput = z.strictObject({
  key: z.string().trim().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/),
  values: z.strictObject(contactFields).partial().required({ name: true, email: true }),
});

const index = (id: string) => ({ published: false, locale: "en", title: id, slug: null,
  publishAt: null, unpublishAt: null, deletedAt: null });
const missing = () => new CmsError("CSV source or row not found.", "NOT_FOUND");
const conflict = () => new CmsError("CSV identity requires review.", "CONFLICT");
const denied = () => new CmsError("CSV source is disabled.", "FORBIDDEN");
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly)
    throw new CmsError("CSV import requires atomic Postgres storage.", "STORAGE_CAPABILITY_MISSING");
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) throw new CmsError("CSV import locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    for (const name of [contactCollection.name, statusSettingsCollection.name, businessActivityCollection.name,
      portalGrantCollection.name, portalPolicyCollection.name, identityLinkCollection.name, incomingCollection.name,
      activityCollection.name, csvSourceCollection.name, csvRowCollection.name].sort())
      await tx.lockCollection(name);
    return fn(tx);
  });
}
async function put(tx: StorageOps, collection: string, id: string, doc: Record<string, unknown>) {
  await tx.putDocument({ collection, id, doc, updatedAt: new Date().toISOString() }, index(id));
}
async function sourceRecord(tx: StorageOps, site: string, id: string, active = true) {
  const row = await tx.getDocument(csvSourceCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) throw missing();
  if (active && row.doc.state !== "active") throw denied();
  return row;
}
const scope = (site: string, id: string): SourceContext => ({ siteId: site, sourceId: "csv-import", instanceId: id, state: "active" });
async function rows(tx: StorageOps, collection: string, where: [string, string][]) {
  const result: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({ collections: [collection],
      where: where.map(([field, value]) => ({ field, value, scalar: true })),
      sort: { field: "id", dir: "asc" }, offset, limit: 1000 });
    result.push(...page.items);
    if (result.length > 10000) throw new CmsError("CSV source exceeds the supported limit.", "CONFLICT");
    if (page.items.length < 1000) return result;
  }
}
export async function createCsvSource(site: string, actor: string, input: z.input<typeof csvSourceInput>) {
  const data = csvSourceInput.parse(input);
  return transaction(async (tx) => {
    const id = crypto.randomUUID(), createdAt = new Date().toISOString();
    await put(tx, csvSourceCollection.name, id, { siteId: site, name: data.name, evidence: data.evidence,
      state: "active", createdAt, createdBy: actor });
    return { id, name: data.name, state: "active" as const };
  });
}
export async function listCsvSources(site: string) {
  return transaction(async (tx) => (await rows(tx, csvSourceCollection.name, [["siteId", site]]))
    .map((r) => ({ id: r.id, name: z.string().parse(r.doc.name), state: z.enum(["active", "revoked"]).parse(r.doc.state) })));
}
function receipt(row: { id: string; doc: Record<string, unknown> }, replayed: boolean) {
  return { id: row.id, state: z.enum(["linked", "pending"]).parse(row.doc.state), replayed };
}
export async function importCsvRow(site: string, actor: string, sourceId: string, input: z.input<typeof csvRowInput>) {
  z.uuid().parse(sourceId);
  const { key, values } = csvRowInput.parse(input);
  const digest = createHash("sha256").update(JSON.stringify(Object.entries(values).sort(([a], [b]) => a.localeCompare(b)))).digest("hex");
  return transaction(async (tx) => {
    await sourceRecord(tx, site, sourceId);
    const prior = await rows(tx, csvRowCollection.name, [["siteId", site], ["sourceId", sourceId], ["key", key]]);
    const same = prior.find((r) => r.doc.digest === digest);
    if (same) return receipt(same, true);
    const links = await rows(tx, identityLinkCollection.name, [["siteId", site], ["sourceId", "csv-import"], ["instanceId", sourceId], ["subject", key]]);
    const active = links.filter((r) => r.doc.state === "active");
    const ambiguous = links.length > 0 && (active.length !== 1 || links.length !== 1);
    if (!prior.length && !links.length && values.email) {
      const match = await tx.queryDocuments({ collections: [contactCollection.name], includeDeleted: true,
        where: [{ or: [{ field: "email", value: values.email, scalar: true }, { field: "aliases", value: values.email }] }], limit: 1 });
      if (!match.items.length) {
        const contact = await saveContact(values, actor, undefined, site, undefined, undefined, false, tx);
        await createIdentityLink(scope(site, sourceId), { subject: key, proofType: "staff-attested-csv",
          verifierId: actor, verifiedAt: new Date().toISOString() }, contact.id, actor, async () => true, tx);
        return recordRow(tx, site, actor, sourceId, key, digest, values.email, false, contact.id, true);
      }
    }
    return recordRow(tx, site, actor, sourceId, key, digest, values.email, Boolean(prior.length || ambiguous), undefined, false);
  });
}
async function recordRow(tx: StorageOps, site: string, _actor: string, sourceId: string, key: string,
  digest: string, email: string, quarantine: boolean, createdId?: string, created = false) {
  const itemKey = createHash("sha256").update(key + ":" + digest).digest("hex");
  const source = scope(site, sourceId);
  const result = await acceptIncoming(source, { siteId: site, itemKey, subject: key, additionalSubjects: [],
    ...(email ? { email } : {}), activityKind: "import-row", summary: "CSV contact import" },
    async () => true, { transaction: tx, unverified: quarantine });
  const incoming = await rows(tx, incomingCollection.name, [["siteId", site], ["sourceId", "csv-import"], ["instanceId", sourceId], ["itemKey", itemKey]]);
  if (incoming.length !== 1) throw conflict();
  const id = crypto.randomUUID();
  const state = result.disposition === "linked" ? "linked" : "pending";
  const doc = { siteId: site, sourceId, key, digest, incomingId: incoming[0]!.id, state,
    ...(createdId ? { contactId: createdId } : {}), createdContact: created };
  await put(tx, csvRowCollection.name, id, doc);
  return receipt({ id, doc }, false);
}
export async function resolveCsvRow(site: string, actor: string, sourceId: string, rowId: string, contactId: string) {
  z.uuid().parse(sourceId); z.uuid().parse(rowId); z.uuid().parse(contactId);
  return transaction(async (tx) => {
    await sourceRecord(tx, site, sourceId);
    const row = await tx.getDocument(csvRowCollection.name, rowId);
    if (!row || row.doc.siteId !== site || row.doc.sourceId !== sourceId) throw missing();
    if (row.doc.state === "linked") {
      if (row.doc.contactId !== contactId) throw conflict();
      return receipt(row, true);
    }
    const key = z.string().parse(row.doc.key);
    const links = await rows(tx, identityLinkCollection.name, [["siteId", site], ["sourceId", "csv-import"], ["instanceId", sourceId], ["subject", key]]);
    if (links.length > 1 || links.some((l) => l.doc.state !== "active" || l.doc.contactId !== contactId)) throw conflict();
    await createIdentityLink(scope(site, sourceId), { subject: key, proofType: "staff-attested-csv",
      verifierId: actor, verifiedAt: new Date().toISOString() }, contactId, actor, async () => true, tx);
    await resolveIncoming(site, actor, { id: z.uuid().parse(row.doc.incomingId), action: "link", contactId },
      async () => true, tx);
    const doc = { ...row.doc, state: "linked", contactId };
    await put(tx, csvRowCollection.name, rowId, doc);
    return receipt({ id: rowId, doc }, false);
  });
}
export async function rollbackCsvSource(site: string, actor: string, sourceId: string) {
  z.uuid().parse(sourceId);
  return transaction(async (tx) => {
    const source = await sourceRecord(tx, site, sourceId, false);
    if (source.doc.state === "revoked") return { revokedLinks: Number(source.doc.revokedLinks),
      retainedCreatedContacts: Number(source.doc.retainedCreatedContacts), replayed: true };
    const links = await rows(tx, identityLinkCollection.name, [["siteId", site], ["sourceId", "csv-import"], ["instanceId", sourceId], ["state", "active"]]);
    const receipts = await rows(tx, csvRowCollection.name, [["siteId", site], ["sourceId", sourceId]]);
    const retainedCreatedContacts = new Set(receipts.filter((r) => r.doc.createdContact === true).map((r) => r.doc.contactId)).size;
    for (const link of links) await revokeIdentityLink(site, link.id, actor, tx);
    const doc = { ...source.doc, state: "revoked", revokedAt: new Date().toISOString(), revokedBy: actor,
      revokedLinks: links.length, retainedCreatedContacts };
    await put(tx, csvSourceCollection.name, sourceId, doc);
    return { revokedLinks: links.length, retainedCreatedContacts, replayed: false };
  });
}

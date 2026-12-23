import { assertFeatureEnabled } from "./feature-controls.ts";
import {
  authorizePortalInTransaction,
  portalIdentitySchema as identitySchema,
} from "./portal-access.ts";
import type { PortalIdentityVerifier } from "./portal-access.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { appendBusinessActivity, businessActivityCollection } from "./business-activity.ts";
import { portalGrantCollection } from "./incoming-model.ts";
import {
  proposalCollection,
  proposalSequenceCollection,
  proposalDraftDocument,
} from "./proposal-draft-model.ts";
import { proposalView } from "./proposal-drafts.ts";
import { invoiceCollection, invoiceSequenceCollection } from "./invoice-model.ts";
import { issueInvoice } from "./invoices.ts";
import { proposalMailLocks, queueProposalMailInTransaction } from "./contact-mail.ts";

const inputSchema = z.strictObject({ id: z.uuid(), revision: z.int().positive() });
const conflict = () => new CmsError("Proposal changed or needs review.", "CONFLICT");
const missing = () => new CmsError("Proposal not found.", "NOT_FOUND");
const forbidden = () => new CmsError("Proposal access denied.", "FORBIDDEN");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const json = (value: unknown) => z.record(z.string(), z.json()).parse(value);
async function transaction<T>(names: Array<string>, fn: (tx: StorageOps) => Promise<T>) {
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
      ...new Set([
        featureControlsCollection.name,
        proposalCollection.name,
        contactCollection.name,
        businessActivityCollection.name,
        ...names,
      ]),
    ].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function proposalAt(tx: StorageOps, site: string, id: string) {
  await assertFeatureEnabled(site, "quotebuilder", tx);
  const row = await tx.getDocument(proposalCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  return proposalDraftDocument.parse(row.doc);
}
async function activeContact(tx: StorageOps, site: string, id: string) {
  const row = await tx.getDocument(contactCollection.name, id);
  if (!row || row.deletedAt || row.doc.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
}
async function save(
  tx: StorageOps,
  id: string,
  doc: z.output<typeof proposalDraftDocument>,
  actor: string,
  summary: string,
) {
  await tx.putDocument(
    { collection: proposalCollection.name, id, doc: json(doc), updatedAt: doc.updatedAt },
    index(id),
  );
  await tx.insertRevision({
    id: crypto.randomUUID(),
    collection: proposalCollection.name,
    docId: id,
    revision: doc._revision,
    doc: json(doc),
    actor,
    summary,
    createdAt: doc.updatedAt,
  });
}
async function nextNumber(tx: StorageOps, site: string) {
  const rows = await tx.queryDocuments({
    collections: [proposalSequenceCollection.name],
    where: [{ field: "siteId", value: site, scalar: true }],
    limit: 2,
  });
  if (rows.items.length > 1) {
    throw conflict();
  }
  const row = rows.items[0];
  const last = row
    ? z
        .int()
        .nonnegative()
        .max(Number.MAX_SAFE_INTEGER - 1)
        .parse(row.doc.lastNumber)
    : 0;
  const id = row?.id ?? crypto.randomUUID();
  await tx.putDocument(
    {
      collection: proposalSequenceCollection.name,
      id,
      doc: { siteId: site, lastNumber: last + 1 },
      updatedAt: new Date().toISOString(),
    },
    index(id),
  );
  return "Q-" + (last + 1);
}
export async function issueProposal(
  site: string,
  actor: string,
  transport: string,
  input: z.input<typeof inputSchema>,
) {
  const data = inputSchema.parse(input);
  return transaction([...proposalMailLocks, proposalSequenceCollection.name], async (tx) => {
    const doc = await proposalAt(tx, site, data.id);
    await activeContact(tx, site, doc.contactId);
    if (
      doc.state === "issued" &&
      doc.issuedFromRevision === data.revision &&
      doc.issuedBy === actor
    ) {
      return proposalView(data.id, doc);
    }
    if (doc.state !== "draft" || doc._revision !== data.revision) {
      throw conflict();
    }
    const number = await nextNumber(tx, site);
    await queueProposalMailInTransaction(tx, site, actor, transport, {
      id: data.id,
      number,
      contactId: doc.contactId,
    });
    const now = new Date().toISOString();
    const issued = proposalDraftDocument.parse({
      ...doc,
      state: "issued",
      number,
      issuedFromRevision: doc._revision,
      issuedAt: now,
      issuedBy: actor,
      updatedBy: actor,
      updatedAt: now,
      _revision: doc._revision + 1,
    });
    proposalView(data.id, issued);
    await save(tx, data.id, issued, actor, "Issued private proposal");
    await appendBusinessActivity(tx, {
      siteId: site,
      target: { type: "contact", id: doc.contactId },
      type: "quote-issued",
      sourceId: data.id,
      revision: issued._revision,
      actor,
      occurredAt: now,
    });
    return proposalView(data.id, issued);
  });
}

/** Staff explicitly issues one invoice from the accepted, immutable proposal snapshot. */
export async function issueProposalInvoice(
  site: string,
  actor: string,
  input: z.input<typeof inputSchema>,
) {
  const data = inputSchema.parse(input);
  return transaction([invoiceCollection.name, invoiceSequenceCollection.name], async (tx) => {
    const doc = await proposalAt(tx, site, data.id);
    if (
      doc.state !== "accepted" ||
      doc._revision !== data.revision ||
      !doc.number ||
      !doc.acceptedAt
    ) {
      throw conflict();
    }
    proposalView(data.id, doc);
    return issueInvoice(
      site,
      actor,
      { key: data.id, contactId: doc.contactId, pricing: doc.pricing },
      tx,
      undefined,
      data,
    );
  });
}

export type ProposalIdentityVerifier = PortalIdentityVerifier;

export async function acceptProposalInTransaction(
  tx: StorageOps,
  data: z.output<typeof inputSchema>,
  proof: z.output<typeof identitySchema>,
) {
  const { grant } = await authorizePortalInTransaction(tx, proof);
  let doc: z.output<typeof proposalDraftDocument>;
  try {
    doc = await proposalAt(tx, proof.siteId, data.id);
  } catch {
    throw forbidden();
  }
  if (doc.contactId !== grant.contactId) {
    throw forbidden();
  }
  if (doc.state !== "issued" || doc._revision !== data.revision || !doc.number || !doc.issuedAt) {
    throw conflict();
  }
  const now = new Date().toISOString();
  const accepted = proposalDraftDocument.parse({
    ...doc,
    state: "accepted",
    acceptedAt: now,
    acceptedPrincipal: proof.principalId,
    updatedBy: proof.principalId,
    updatedAt: now,
    _revision: doc._revision + 1,
  });
  await save(tx, data.id, accepted, proof.principalId, "Accepted private proposal");
  await appendBusinessActivity(tx, {
    siteId: proof.siteId,
    target: { type: "contact", id: doc.contactId },
    type: "quote-accepted",
    sourceId: data.id,
    revision: accepted._revision,
    actor: proof.principalId,
    occurredAt: now,
  });
  return proposalView(data.id, accepted);
}
async function acceptProposal(
  data: z.output<typeof inputSchema>,
  proof: z.output<typeof identitySchema>,
) {
  return transaction(
    [portalGrantCollection.name, portalPolicyCollection.name, featureControlsCollection.name],
    (tx) => acceptProposalInTransaction(tx, data, proof),
  );
}

/** The host verifier must validate its authenticated session and return the bound grant and principal. */
export async function handleProposalAcceptance(
  request: Request,
  host: { verifyIdentity: ProposalIdentityVerifier },
) {
  const response = (status: number, body: unknown) =>
    Response.json(body, {
      status,
      headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
    });
  try {
    if (request.method !== "POST") {
      return response(405, { ok: false });
    }
    const url = new URL(request.url);
    if (
      (url.protocol !== "https:" &&
        !(
          url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        )) ||
      request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
        "application/json"
    ) {
      return response(403, { ok: false });
    }
    const proof = identitySchema.safeParse(await host.verifyIdentity(request));
    if (!proof.success) {
      return response(403, { ok: false });
    }
    const length = request.headers.get("content-length");
    if ((length && (!/^\d+$/.test(length) || Number(length) > 8192)) || !request.body) {
      return response(400, { ok: false });
    }
    const reader = request.body.getReader();
    const chunks: Array<Uint8Array> = [];
    let size = 0;
    for (;;) {
      const part = await reader.read();
      if (part.done) {
        break;
      }
      size += part.value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        return response(400, { ok: false });
      }
      chunks.push(part.value);
    }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.length;
    }
    const data = inputSchema.safeParse(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
    );
    if (!data.success) {
      return response(400, { ok: false });
    }
    return response(200, await acceptProposal(data.data, proof.data));
  } catch (error) {
    if (error instanceof CmsError) {
      if (error.code === "CONFLICT") {
        return response(409, { ok: false });
      }
      if (error.code === "FORBIDDEN" || error.code === "NOT_FOUND") {
        return response(403, { ok: false });
      }
    }
    if (error instanceof SyntaxError || error instanceof TypeError) {
      return response(400, { ok: false });
    }
    return response(503, { ok: false });
  }
}

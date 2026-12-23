import { assertFeatureEnabled } from "./feature-controls.ts";
import { CmsError } from "@tanstack/cms-core";
import { commitDocument, getStorage, systemContext } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { assertNoContactWebhook, contactFields, contactView } from "./contacts.ts";
import { businessActivityCollection } from "./business-activity.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { portalGrantCollection } from "./incoming-model.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import {
  authorizePortalInTransaction,
  portalDenied,
  portalIdentitySchema,
} from "./portal-access.ts";
import type { PortalIdentityVerifier } from "./portal-access.ts";
import { proposalCollection, proposalDraftDocument } from "./proposal-draft-model.ts";
import { proposalView } from "./proposal-drafts.ts";
import { acceptProposalInTransaction } from "./proposal-issuance.ts";
import { invoiceCollection } from "./invoice-model.ts";
import { readInvoiceInTransaction } from "./invoices.ts";
import { receiptCollection, reversalCollection } from "./receipt-ledger-model.ts";
import { ledgerInTransaction } from "./receipt-ledger.ts";

const fields = z
  .strictObject({
    name: contactFields.name.optional(),
    address1: contactFields.address1,
    address2: contactFields.address2,
    city: contactFields.city,
    county: contactFields.county,
    postcode: contactFields.postcode,
    country: contactFields.country,
  })
  .refine((value) => Object.keys(value).length > 0);
const page = {
  offset: z.int().min(0).max(1_000_000).default(0),
  limit: z.int().min(1).max(50).default(25),
};
const command = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("profile") }),
  z.strictObject({ action: z.literal("update-profile"), revision: z.int().positive(), fields }),
  z.strictObject({ action: z.literal("proposals"), ...page }),
  z.strictObject({ action: z.literal("proposal"), id: z.uuid() }),
  z.strictObject({
    action: z.literal("accept-proposal"),
    id: z.uuid(),
    revision: z.int().positive(),
  }),
  z.strictObject({ action: z.literal("invoices"), ...page }),
  z.strictObject({ action: z.literal("invoice"), id: z.uuid() }),
  z.strictObject({ action: z.literal("transactions"), id: z.uuid() }),
]);
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Portal requires writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Portal locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      portalGrantCollection.name,
      portalPolicyCollection.name,
      featureControlsCollection.name,
      proposalCollection.name,
      invoiceCollection.name,
      receiptCollection.name,
      reversalCollection.name,
      businessActivityCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
function profile(id: string, doc: Record<string, unknown>) {
  const c = contactView(id, doc);
  return {
    id,
    revision: c.revision,
    name: c.name,
    email: c.email,
    address1: c.address1,
    address2: c.address2,
    city: c.city,
    county: c.county,
    postcode: c.postcode,
    country: c.country,
  };
}
async function proposalForClient(tx: StorageOps, site: string, contactId: string, id: string) {
  await assertFeatureEnabled(site, "quotebuilder", tx);
  const row = await tx.getDocument(proposalCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site || row.doc.contactId !== contactId) {
    throw portalDenied();
  }
  const doc = proposalDraftDocument.parse(row.doc);
  if (doc.state === "draft" || !doc.number) {
    throw portalDenied();
  }
  return proposalView(id, doc);
}
async function execute(
  input: z.output<typeof command>,
  proof: z.output<typeof portalIdentitySchema>,
) {
  return transaction(async (tx) => {
    const { grant, contact } = await authorizePortalInTransaction(tx, proof);
    const site = proof.siteId,
      contactId = grant.contactId;
    switch (input.action) {
      case "profile":
        return profile(contactId, contact.doc);
      case "update-profile": {
        assertNoContactWebhook();
        if (contact.doc._revision !== input.revision) {
          throw new CmsError("Contact changed.", "CONFLICT");
        }
        const current = contactView(contactId, contact.doc);
        const { id: _id, revision: _revision, ...details } = current;
        const saved = await commitDocument(
          contactCollection.name,
          contactId,
          {
            ...Object.fromEntries(
              Object.entries(details).filter(([, value]) => value !== undefined),
            ),
            ...input.fields,
            siteId: site,
            aliasSearch: (details.aliases ?? []).join(" "),
            published: false,
          },
          {
            actor: proof.principalId,
            expectedRevision: input.revision,
            expectedPendingVersion: 0,
            ctx: systemContext("Verified client portal profile update"),
          },
        );
        return profile(contactId, saved);
      }
      case "proposal":
        return proposalForClient(tx, site, contactId, input.id);
      case "accept-proposal":
        await proposalForClient(tx, site, contactId, input.id);
        return acceptProposalInTransaction(tx, { id: input.id, revision: input.revision }, proof);
      case "invoice": {
        const invoice = await readInvoiceInTransaction(tx, site, input.id);
        if (invoice.contactId !== contactId) {
          throw portalDenied();
        }
        return invoice;
      }
      case "transactions": {
        const invoice = await readInvoiceInTransaction(tx, site, input.id);
        if (invoice.contactId !== contactId) {
          throw portalDenied();
        }
        const result = await ledgerInTransaction(tx, site, input.id);
        if (result.invoice.contactId !== contactId) {
          throw portalDenied();
        }
        return {
          items: result.receipts.map(({ id, amountMinor, currency, occurredAt, status }) => ({
            id,
            amountMinor,
            currency,
            occurredAt,
            status,
          })),
          reversals: result.reversals.map(({ id, receiptId, amountMinor, occurredAt }) => ({
            id,
            receiptId,
            amountMinor,
            occurredAt,
          })),
        };
      }
      case "proposals":
      case "invoices": {
        const proposals = input.action === "proposals";
        const rows = await tx.queryDocuments({
          collections: [proposals ? proposalCollection.name : invoiceCollection.name],
          where: [
            { field: "siteId", value: site, scalar: true },
            { field: "contactId", value: contactId, scalar: true },
            ...(proposals
              ? [
                  {
                    or: [
                      { field: "state", value: "issued", scalar: true },
                      { field: "state", value: "accepted", scalar: true },
                    ],
                  },
                ]
              : []),
          ],
          sort: { field: "id", dir: "asc" },
          offset: input.offset,
          limit: input.limit + 1,
        });
        const items = [];
        for (const row of rows.items.slice(0, input.limit)) {
          items.push(
            proposals
              ? await proposalForClient(tx, site, contactId, row.id)
              : await readInvoiceInTransaction(tx, site, row.id),
          );
        }
        return { items, hasMore: rows.items.length > input.limit };
      }
    }
  });
}

/** The host verifies its session, expiry and principal on every request. */
export async function handleClientPortalRequest(
  request: Request,
  host: { verifyIdentity: PortalIdentityVerifier },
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
      request.headers.get("origin") !== url.origin ||
      request.headers.get("sec-fetch-site") === "cross-site" ||
      request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
        "application/json"
    ) {
      return response(403, { ok: false });
    }
    const proof = portalIdentitySchema.safeParse(await host.verifyIdentity(request));
    if (!proof.success) {
      return response(403, { ok: false });
    }
    const length = request.headers.get("content-length");
    if ((length && (!/^\d+$/.test(length) || Number(length) > 8192)) || !request.body) {
      return response(400, { ok: false });
    }
    const reader = request.body.getReader(),
      chunks: Array<Uint8Array> = [];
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
    const input = command.safeParse(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)),
    );
    if (!input.success) {
      return response(400, { ok: false });
    }
    return response(200, await execute(input.data, proof.data));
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

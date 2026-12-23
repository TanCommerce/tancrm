import { createHash } from "node:crypto";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { contactFields, contactView, saveContact, searchInput } from "./contacts.ts";
import { businessActivityCollection } from "./business-activity-model.ts";
import { statusSettingsCollection } from "./status-model.ts";
import { getStatusSettings } from "./status-settings.ts";
import { portalGrantCollection, opaqueReferenceSchema } from "./incoming-model.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { getFeatureControls } from "./feature-controls.ts";
import { apiReceiptCollection } from "./crm-api-model.ts";

const grantSchema = z.strictObject({
  keyId: opaqueReferenceSchema(128),
  siteId: z.string().min(1).max(255),
  scopes: z.array(z.enum(["contacts:read", "contacts:write"])).max(2),
});
export type CrmApiGrant = z.infer<typeof grantSchema>;
export interface CrmApiHost {
  basePath: string;
  siteId: string;
  /** Authenticate the bearer credential on the original request. */
  verifyKey: (request: Request) => unknown;
  /** Recheck revocation and all scopes represented by this grant. */
  isKeyActive: (grant: CrmApiGrant) => boolean | Promise<boolean>;
}
const createInput = z.strictObject({
  ...contactFields,
  status: contactFields.status.optional(),
  email: contactFields.email.refine((v) => v.length > 0),
});
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const index = (id: string) => ({
  published: false,
  locale: "en",
  title: id,
  slug: null,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const respond = (status: number, body: unknown, extra: Record<string, string> = {}) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra },
  });
async function json(request: Request) {
  if (
    request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
      "application/json" ||
    !request.body
  ) {
    throw new SyntaxError();
  }
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > 32_768)) {
    throw new SyntaxError();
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
    if (size > 32_768) {
      await reader.cancel();
      throw new SyntaxError();
    }
    chunks.push(part.value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.length;
  }
  return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes)) as unknown;
}
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError("CRM API requires atomic Postgres storage.", "STORAGE_CAPABILITY_MISSING");
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("CRM API locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      statusSettingsCollection.name,
      businessActivityCollection.name,
      portalGrantCollection.name,
      portalPolicyCollection.name,
      featureControlsCollection.name,
      apiReceiptCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function active(host: CrmApiHost, grant: CrmApiGrant) {
  try {
    return (await host.isKeyActive(grant)) === true;
  } catch {
    return false;
  }
}
export async function handleCrmApiRequest(request: Request, host: CrmApiHost) {
  try {
    const url = new URL(request.url);
    if (
      (url.protocol !== "https:" &&
        !(
          url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
        )) ||
      !/^\/(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+$/.test(host.basePath) ||
      url.search ||
      (request.headers.has("origin") && request.headers.get("origin") !== url.origin)
    ) {
      return respond(403, { ok: false });
    }
    const prefix = host.basePath + "/v1/contacts";
    const path = url.pathname;
    const id = path.startsWith(prefix + "/") ? path.slice(prefix.length + 1) : "";
    const route =
      path === prefix
        ? "create"
        : path === prefix + "/search"
          ? "search"
          : z.uuid().safeParse(id).success
            ? "get"
            : undefined;
    if (!route) {
      return respond(404, { ok: false });
    }
    const method = route === "get" ? "GET" : "POST";
    if (request.method !== method) {
      return respond(405, { ok: false }, { Allow: method });
    }
    if (!/^Bearer [^\s]+$/i.test(request.headers.get("authorization") ?? "")) {
      return respond(403, { ok: false });
    }
    let proof: ReturnType<typeof grantSchema.safeParse>;
    try {
      proof = grantSchema.safeParse(await host.verifyKey(request));
    } catch {
      return respond(403, { ok: false });
    }
    if (
      !proof.success ||
      proof.data.siteId !== host.siteId ||
      !proof.data.scopes.includes("contacts:read") ||
      (route === "create" && !proof.data.scopes.includes("contacts:write"))
    ) {
      return respond(403, { ok: false });
    }
    const grant = proof.data;
    const raw = route === "get" ? undefined : await json(request);
    const parsed =
      route === "create"
        ? createInput.safeParse(raw)
        : route === "search"
          ? searchInput.safeParse(raw)
          : undefined;
    if (parsed && !parsed.success) {
      return respond(400, { ok: false });
    }
    const key = request.headers.get("idempotency-key");
    if (route === "create" && (!key || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(key))) {
      return respond(400, { ok: false });
    }
    return await transaction(async (tx) => {
      if (
        !(await getFeatureControls(host.siteId, tx)).features.find((f) => f.key === "api")?.enabled
      ) {
        return respond(404, { ok: false });
      }
      if (!(await active(host, grant))) {
        return respond(403, { ok: false });
      }
      const authorized = async (status: number, body: unknown) =>
        (await active(host, grant)) ? respond(status, body) : respond(403, { ok: false });
      if (route === "get") {
        const row = await tx.getDocument(contactCollection.name, id);
        if (!row || row.deletedAt || row.doc.deletedAt || row.doc.siteId !== host.siteId) {
          return respond(404, { ok: false });
        }
        return authorized(200, { version: "v1", data: contactView(row.id, row.doc) });
      }
      if (route === "search" && parsed?.success) {
        const data = searchInput.parse(parsed.data);
        if (
          data.status &&
          !(await getStatusSettings(host.siteId, tx)).statuses.some((s) => s.key === data.status)
        ) {
          return respond(400, { ok: false });
        }
        const where: Array<
          | { field: string; value: string; scalar?: boolean; op?: "contains" }
          | { or: Array<{ field: string; value: string; op: "contains" }> }
        > = [{ field: "siteId", value: host.siteId, scalar: true }];
        if (data.status) {
          where.push({ field: "status", value: data.status, scalar: true });
        }
        if (data.query) {
          where.push({
            or: ["name", "email", "aliasSearch"].map((field) => ({
              field,
              value: data.query!,
              op: "contains" as const,
            })),
          });
        }
        const page = await tx.queryDocuments({
          collections: [contactCollection.name],
          where,
          sort: data.sort ?? { field: "id", dir: "asc" },
          offset: data.offset,
          limit: data.limit + 1,
        });
        return authorized(200, {
          version: "v1",
          data: {
            items: page.items.slice(0, data.limit).map((r) => contactView(r.id, r.doc)),
            hasMore: page.items.length > data.limit,
          },
        });
      }
      if (route !== "create" || !key) {
        return respond(400, { ok: false });
      }
      const data = createInput.parse(raw),
        keyHash = hash(key),
        payloadHash = hash(JSON.stringify(data));
      const prior = await tx.queryDocuments({
        collections: [apiReceiptCollection.name],
        where: [
          { field: "siteId", value: host.siteId, scalar: true },
          { field: "keyId", value: grant.keyId, scalar: true },
          { field: "keyHash", value: keyHash, scalar: true },
        ],
        limit: 2,
      });
      if (prior.items.length > 1) {
        return respond(409, { ok: false });
      }
      const receipt = prior.items[0];
      if (receipt) {
        if (receipt.doc.payloadHash !== payloadHash) {
          return respond(409, { ok: false });
        }
        const row = await tx.getDocument(
          contactCollection.name,
          z.uuid().parse(receipt.doc.contactId),
        );
        if (!row || row.deletedAt || row.doc.deletedAt || row.doc.siteId !== host.siteId) {
          return respond(404, { ok: false });
        }
        return authorized(200, {
          version: "v1",
          data: contactView(row.id, row.doc),
          replayed: true,
        });
      }
      const contact = await saveContact(
        data,
        "api:" + hash(grant.keyId).slice(0, 32),
        undefined,
        host.siteId,
        undefined,
        undefined,
        false,
        tx,
      );
      const receiptId = crypto.randomUUID();
      await tx.putDocument(
        {
          collection: apiReceiptCollection.name,
          id: receiptId,
          updatedAt: new Date().toISOString(),
          doc: {
            siteId: host.siteId,
            keyId: grant.keyId,
            keyHash,
            payloadHash,
            contactId: contact.id,
            createdAt: new Date().toISOString(),
          },
        },
        index(receiptId),
      );
      if (!(await active(host, grant))) {
        throw new CmsError("Grant revoked.", "FORBIDDEN");
      }
      return respond(201, { version: "v1", data: contact, replayed: false });
    });
  } catch (error) {
    if (error instanceof CmsError) {
      if (error.code === "FORBIDDEN") {
        return respond(403, { ok: false });
      }
      if (error.code === "NOT_FOUND") {
        return respond(404, { ok: false });
      }
      if (error.code === "CONFLICT") {
        return respond(409, { ok: false });
      }
      if (error.code === "BAD_REQUEST" || error.code === "VALIDATION_FAILED") {
        return respond(400, { ok: false });
      }
    }
    // Error classes distinguish malformed requests from service failures.
    // eslint-disable-next-line @nkzw/no-instanceof
    if (error instanceof SyntaxError || error instanceof TypeError || error instanceof z.ZodError) {
      return respond(400, { ok: false });
    }
    return respond(503, { ok: false });
  }
}

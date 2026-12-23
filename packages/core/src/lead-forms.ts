import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { assertFeatureEnabled } from "./feature-controls.ts";
import { incomingEnvelopeSchema, sourceContextSchema } from "./incoming-model.ts";
import { acceptIncoming } from "./incoming.ts";
import {
  leadFormCollection,
  leadFormDocument,
  leadFormInput,
  leadSubmission,
} from "./lead-form-model.ts";

const collection = leadFormCollection.name;
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const missing = () => new CmsError("Form not found.", "NOT_FOUND");
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Forms require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Form locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [collection, featureControlsCollection.name].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
function view(id: string, doc: Record<string, unknown>) {
  const {
    siteId: _site,
    createdBy: _cb,
    updatedBy: _ub,
    createdAt: _ca,
    updatedAt: _ua,
    _revision,
    ...fields
  } = leadFormDocument.parse(doc);
  return { id, revision: _revision, ...fields };
}
export async function nativeFormExists(site: string, id: string, tx?: StorageOps) {
  if (!z.uuid().safeParse(id).success) {
    return false;
  }
  const row = await (tx ?? (await getStorage())).getDocument(collection, id);
  return Boolean(row && !row.deletedAt && row.doc.siteId === site);
}
async function formAt(tx: StorageOps, site: string, id: string) {
  const row = await tx.getDocument(collection, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  return { row, doc: leadFormDocument.parse(row.doc) };
}
export async function saveLeadForm(site: string, actor: string, input: unknown) {
  const data = leadFormInput.parse(input);
  z.string().min(1).max(128).parse(actor);
  return transaction(async (tx) => {
    await assertFeatureEnabled(site, "forms", tx);
    const row = await tx.getDocument(collection, data.id);
    if (row && (row.deletedAt || row.doc.siteId !== site)) {
      throw missing();
    }
    const prior = row ? leadFormDocument.parse(row.doc) : undefined;
    const { id, revision, ...fields } = data;
    if (
      prior &&
      revision === 0 &&
      prior._revision === 1 &&
      prior.createdBy === actor &&
      Object.entries(fields).every(([key, value]) => prior[key as keyof typeof prior] === value)
    ) {
      return view(id, prior);
    }
    if ((prior?._revision ?? 0) !== revision) {
      throw new CmsError("Form changed. Reload before saving.", "CONFLICT");
    }
    const now = new Date().toISOString();
    const doc = {
      ...fields,
      siteId: site,
      createdBy: prior?.createdBy ?? actor,
      createdAt: prior?.createdAt ?? now,
      updatedBy: actor,
      updatedAt: now,
      _revision: revision + 1,
    };
    await tx.putDocument({ collection, id, doc, updatedAt: now }, index(id));
    await tx.insertRevision({
      id: crypto.randomUUID(),
      collection,
      docId: id,
      revision: revision + 1,
      doc,
      actor,
      summary: "Saved CRM lead form",
      createdAt: now,
    });
    return view(id, doc);
  });
}
export async function listLeadForms(site: string) {
  return transaction(async (tx) => {
    await assertFeatureEnabled(site, "forms", tx);
    const items: Array<ReturnType<typeof view>> = [];
    for (let offset = 0; ; offset += 1000) {
      const page = await tx.queryDocuments({
        collections: [collection],
        where: [{ field: "siteId", value: site, scalar: true }],
        sort: { field: "id", dir: "asc" },
        offset,
        limit: 1000,
      });
      items.push(...page.items.map((r) => view(r.id, r.doc)));
      if (page.items.length < 1000) {
        break;
      }
    }
    return { items };
  });
}
export type LeadFormHost = {
  siteId: string;
  formId: string;
  allowedOrigin: string;
  /** Use trusted host client identity and a durable rate limiter. */
  allowSubmission: (request: Request) => boolean | Promise<boolean>;
};
const response = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff" },
  });
async function boundedBody(request: Request) {
  const length = request.headers.get("content-length");
  if (length && (!/^\d+$/.test(length) || Number(length) > 8192)) {
    return undefined;
  }
  if (!request.body) {
    return undefined;
  }
  const reader = request.body.getReader();
  const chunks: Array<Uint8Array> = [];
  let size = 0;
  try {
    for (;;) {
      const part = await reader.read();
      if (part.done) {
        break;
      }
      size += part.value.byteLength;
      if (size > 8192) {
        await reader.cancel();
        return undefined;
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
  } catch {
    return undefined;
  }
}
/** Mount on a host-owned route with a trusted site, origin and rate limiter. */
export function handleLeadFormRequest(request: Request, host: LeadFormHost) {
  return handleFormRequest(request, host);
}
/** Native equivalent for the enquiry workflow. Mount on a host-owned route. */
export function handleEnquiryWorkflowRequest(request: Request, host: LeadFormHost) {
  return handleFormRequest(request, host, "jetpackforms");
}
async function handleFormRequest(request: Request, host: LeadFormHost, workflow?: "jetpackforms") {
  try {
    const origin = new URL(host.allowedOrigin);
    if (
      origin.origin !== host.allowedOrigin ||
      (origin.protocol !== "https:" &&
        !(
          origin.protocol === "http:" &&
          ["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
        )) ||
      new URL(request.url).origin !== origin.origin ||
      !z.uuid().safeParse(host.formId).success
    ) {
      return response(403, { ok: false });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return response(405, { ok: false });
    }
    if (
      request.method === "POST" &&
      (request.headers.get("origin") !== origin.origin ||
        request.headers.get("sec-fetch-site") === "cross-site" ||
        request.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase() !==
          "application/json")
    ) {
      return response(403, { ok: false });
    }
    const form = await transaction(async (tx) => {
      await assertFeatureEnabled(host.siteId, "forms", tx);
      if (workflow) {
        await assertFeatureEnabled(host.siteId, workflow, tx);
      }
      const { doc } = await formAt(tx, host.siteId, host.formId);
      if (!doc.enabled) {
        throw missing();
      }
      return doc;
    });
    if (request.method === "GET") {
      const { title, introduction, nameLabel, emailLabel, messageLabel } = form;
      return response(200, { title, introduction, nameLabel, emailLabel, messageLabel });
    }
    if (
      typeof host.allowSubmission !== "function" ||
      (await host.allowSubmission(request)) !== true
    ) {
      return response(429, { ok: false });
    }
    const parsed = leadSubmission.safeParse(await boundedBody(request));
    if (!parsed.success) {
      return response(400, { ok: false });
    }
    const data = parsed.data;
    const source = sourceContextSchema.parse({
      siteId: host.siteId,
      sourceId: "native-form",
      instanceId: host.formId,
      state: "active",
    });
    const envelope = incomingEnvelopeSchema.parse({
      siteId: host.siteId,
      itemKey: data.submissionKey,
      subject: "submission:" + data.submissionKey,
      email: data.email,
      activityKind: "enquiry",
      summary: `Name: ${data.name}\nMessage: ${data.message}`,
    });
    await acceptIncoming(
      source,
      envelope,
      async (_source, tx) => {
        if (!tx) {
          return false;
        }
        try {
          await assertFeatureEnabled(host.siteId, "forms", tx);
          if (workflow) {
            await assertFeatureEnabled(host.siteId, workflow, tx);
          }
          const { doc } = await formAt(tx, host.siteId, host.formId);
          return doc.enabled && doc._revision === form._revision;
        } catch {
          return false;
        }
      },
      { lockCollections: [collection, featureControlsCollection.name], unverified: true },
    );
    return response(202, { ok: true });
  } catch (error) {
    if (error instanceof CmsError) {
      if (error.code === "NOT_FOUND" || error.code === "FORBIDDEN") {
        return response(404, { ok: false });
      }
      if (error.code === "CONFLICT") {
        return response(409, { ok: false });
      }
    }
    return response(503, { ok: false });
  }
}

import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { contactMergeCollection } from "./contact-merge-model.ts";
import {
  attachmentBlobCollection,
  attachmentCollection,
  attachmentFilename,
  attachmentInput,
  attachmentListInput,
  attachmentType,
  maxAttachmentBytes,
} from "./contact-attachment-model.ts";

const files = attachmentCollection.name;
const blobs = attachmentBlobCollection.name;
const index = (title: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const unavailable = () => new CmsError("Attachment not found.", "NOT_FOUND");
const invalid = () => new CmsError("Unsupported or invalid attachment.", "BAD_REQUEST");
const metadata = z.object({
  siteId: z.string(),
  contactId: z.uuid(),
  uploadKey: z.uuid(),
  filename: attachmentFilename,
  contentType: attachmentType,
  size: z.int().positive().max(maxAttachmentBytes),
  checksum: z.string().regex(/^[a-f0-9]{64}$/),
  actor: z.string().min(1).max(128),
  createdAt: z.iso.datetime(),
});
function view(id: string, doc: Record<string, unknown>) {
  const file = metadata.parse(doc);
  return {
    id,
    contactId: file.contactId,
    filename: file.filename,
    contentType: file.contentType,
    size: file.size,
    checksum: file.checksum,
    actor: file.actor,
    createdAt: file.createdAt,
  };
}
function decode(data: string) {
  if (data.length % 4 || /[^A-Za-z0-9+/=]/.test(data)) {
    throw invalid();
  }
  let binary: string;
  try {
    binary = atob(data);
  } catch {
    throw invalid();
  }
  if (!binary.length || binary.length > maxAttachmentBytes || btoa(binary) !== data) {
    throw invalid();
  }
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}
async function checksum(bytes: Uint8Array<ArrayBuffer>) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
function validateFile(filename: string, type: z.output<typeof attachmentType>, bytes: Uint8Array) {
  if (filename.lastIndexOf(".") <= 0) {
    throw invalid();
  }
  const extension = filename.toLowerCase().split(".").at(-1);
  const starts = (...prefix: Array<number>) => prefix.every((v, i) => bytes[i] === v);
  if (type === "application/pdf" && extension === "pdf" && starts(0x25, 0x50, 0x44, 0x46, 0x2d)) {
    return;
  }
  if (
    type === "image/png" &&
    extension === "png" &&
    starts(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)
  ) {
    return;
  }
  if (
    type === "image/jpeg" &&
    (extension === "jpg" || extension === "jpeg") &&
    starts(0xff, 0xd8, 0xff)
  ) {
    return;
  }
  if (type === "text/plain" && extension === "txt") {
    let text: string;
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    } catch {
      throw invalid();
    }
    const safeText = Array.from(text).every((char) => {
      const code = char.codePointAt(0)!;
      return code === 9 || code === 10 || code === 13 || (code >= 32 && (code < 127 || code > 159));
    });
    if (safeText && !/^\s*(?:<!doctype\s+html|<html|<script|<svg|<\?xml)/iu.test(text)) {
      return;
    }
  }
  throw invalid();
}
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Attachments require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Attachment locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [files, blobs, contactCollection.name, contactMergeCollection.name].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function lineage(tx: StorageOps, site: string, contactId: string) {
  z.uuid().parse(contactId);
  const contact = await tx.getDocument(contactCollection.name, contactId);
  if (!contact || contact.deletedAt || contact.doc.siteId !== site) {
    throw unavailable();
  }
  const ids = new Set([contactId]);
  const queue = [contactId];
  while (queue.length) {
    const primary = queue.shift()!;
    const links = await tx.queryDocuments({
      collections: [contactMergeCollection.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "primaryId", value: primary, scalar: true },
      ],
      limit: 1001,
    });
    for (const link of links.items) {
      const id = z.uuid().parse(link.doc.secondaryId);
      const source = await tx.getDocument(contactCollection.name, id);
      if (ids.has(id) || ids.size >= 1000 || !source || source.doc.siteId !== site) {
        throw new CmsError("Merged attachment history needs review.", "CONFLICT");
      }
      ids.add(id);
      queue.push(id);
    }
  }
  return ids;
}
export async function uploadContactAttachment(site: string, actor: string, input: unknown) {
  const data = attachmentInput.parse(input);
  z.string().min(1).max(128).parse(actor);
  const bytes = decode(data.data);
  validateFile(data.filename, data.contentType, bytes);
  const hash = await checksum(bytes);
  return transaction(async (tx) => {
    const contact = await tx.getDocument(contactCollection.name, data.contactId);
    if (!contact || contact.deletedAt || contact.doc.siteId !== site) {
      throw unavailable();
    }
    const prior = await tx.queryDocuments({
      collections: [files],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "contactId", value: data.contactId, scalar: true },
        { field: "uploadKey", value: data.uploadKey, scalar: true },
      ],
    });
    if (prior.items.length > 1) {
      throw new CmsError("Attachment history is conflicting.", "CONFLICT");
    }
    if (prior.items[0]) {
      const file = metadata.parse(prior.items[0].doc);
      if (
        file.checksum !== hash ||
        file.filename !== data.filename ||
        file.contentType !== data.contentType ||
        file.actor !== actor
      ) {
        throw new CmsError("Upload key was already used.", "CONFLICT");
      }
      return view(prior.items[0].id, prior.items[0].doc);
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const doc = metadata.parse({
      siteId: site,
      contactId: data.contactId,
      uploadKey: data.uploadKey,
      filename: data.filename,
      contentType: data.contentType,
      size: bytes.length,
      checksum: hash,
      actor,
      createdAt: now,
    });
    await tx.putDocument({ collection: files, id, doc, updatedAt: now }, index(data.filename));
    await tx.putDocument(
      {
        collection: blobs,
        id,
        doc: { siteId: site, attachmentId: id, data: data.data },
        updatedAt: now,
      },
      index(id),
    );
    return view(id, doc);
  });
}
export async function listContactAttachments(
  site: string,
  contactId: string,
  offset = 0,
  limit = 25,
) {
  const input = attachmentListInput.parse({ contactId, offset, limit });
  return transaction(async (tx) => {
    const ids = await lineage(tx, site, contactId);
    const result = await tx.queryDocuments({
      collections: [files],
      where: [
        { field: "siteId", value: site, scalar: true },
        { or: [...ids].map((id) => ({ field: "contactId", value: id, scalar: true })) },
      ],
      sort: { field: "id", dir: "desc" },
      offset: input.offset,
      limit: input.limit + 1,
    });
    return {
      items: result.items.slice(0, input.limit).map((r) => view(r.id, r.doc)),
      hasMore: result.items.length > input.limit,
    };
  });
}
export async function getContactAttachment(site: string, contactId: string, id: string) {
  z.uuid().parse(id);
  return transaction(async (tx) => {
    const ids = await lineage(tx, site, contactId);
    const file = await tx.getDocument(files, id);
    if (
      !file ||
      file.deletedAt ||
      file.doc.siteId !== site ||
      !ids.has(z.uuid().parse(file.doc.contactId))
    ) {
      throw unavailable();
    }
    const info = metadata.parse(file.doc);
    const blob = await tx.getDocument(blobs, id);
    if (!blob || blob.doc.siteId !== site || blob.doc.attachmentId !== id) {
      throw unavailable();
    }
    const data = z.string().parse(blob.doc.data);
    const bytes = decode(data);
    if (bytes.length !== info.size || (await checksum(bytes)) !== info.checksum) {
      throw new CmsError("Attachment integrity check failed.", "CONFLICT");
    }
    return { ...view(id, file.doc), data };
  });
}

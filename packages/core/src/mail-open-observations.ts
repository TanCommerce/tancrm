import { contactCollection } from "./definition.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import type { z } from "zod";
import { contactMailCollection, contactMailDocument } from "./contact-mail-model.ts";
import {
  mailOpenCollection,
  mailOpenDocument,
  mailOpenScope,
  verifiedMailOpen,
} from "./mail-open-model.ts";

export type MailOpenScope = z.output<typeof mailOpenScope>;
export type MailOpenVerifier = {
  /** Check the current host connection for this site and transport. */
  authorize(scope: MailOpenScope): boolean | Promise<boolean>;
  /** Authenticate the original request and return only verified event fields. */
  verify(request: Request, scope: MailOpenScope): unknown;
};
const denied = () => new CmsError("Mail observation is not authorized.", "FORBIDDEN");
const conflict = () =>
  new CmsError("Mail observation conflicts with its stored receipt.", "CONFLICT");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
async function rows(
  tx: StorageOps,
  collection: string,
  site: string,
  field: string,
  value: string,
) {
  const items: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field, value, scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    items.push(...page.items);
    if (page.items.length < 1000) {
      return items;
    }
  }
}
async function authorized(verifier: MailOpenVerifier, scope: MailOpenScope) {
  try {
    if ((await verifier.authorize(scope)) === true) {
      return;
    }
  } catch {
    /* deny */
  }
  throw denied();
}
export async function recordVerifiedContactMailOpen(
  request: Request,
  scopeInput: MailOpenScope,
  verifier: MailOpenVerifier,
) {
  const scope = mailOpenScope.parse(scopeInput);
  await authorized(verifier, scope);
  let event: z.output<typeof verifiedMailOpen>;
  try {
    event = verifiedMailOpen.parse(await verifier.verify(request, scope));
  } catch {
    throw denied();
  }
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Mail observations require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Mail observation locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      contactMailCollection.name,
      mailOpenCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    await authorized(verifier, scope);
    const matches = (
      await rows(tx, contactMailCollection.name, scope.siteId, "receipt", event.receipt)
    )
      .map((row) => ({ id: row.id, doc: contactMailDocument.parse(row.doc) }))
      .filter(
        (row) =>
          row.doc.transportId === scope.transportId &&
          ["accepted", "delivered"].includes(row.doc.state),
      );
    if (matches.length !== 1) {
      throw conflict();
    }
    const mail = matches[0];
    const contact = await tx.getDocument(contactCollection.name, mail.doc.contactId);
    if (!contact || contact.deletedAt || contact.doc.siteId !== scope.siteId) {
      throw conflict();
    }
    const time = Date.parse(event.observedAt);
    const now = new Date().toISOString();
    if (time < Date.parse(mail.doc.createdAt) || time > Date.parse(now)) {
      throw conflict();
    }
    const prior = (
      await rows(tx, mailOpenCollection.name, scope.siteId, "eventKey", event.eventKey)
    )
      .map((row) => mailOpenDocument.parse(row.doc))
      .filter((doc) => doc.transportId === scope.transportId);
    if (prior.length > 1) {
      throw conflict();
    }
    if (prior[0]) {
      const doc = prior[0];
      if (
        doc.mailId !== mail.id ||
        doc.receipt !== event.receipt ||
        doc.observedAt !== event.observedAt ||
        doc.evidenceRef !== event.evidenceRef
      ) {
        throw conflict();
      }
      return { mailId: mail.id, recorded: true };
    }
    const id = crypto.randomUUID();
    const doc = mailOpenDocument.parse({
      ...scope,
      ...event,
      mailId: mail.id,
      contactId: mail.doc.contactId,
      recordedAt: now,
    });
    await tx.putDocument(
      { collection: mailOpenCollection.name, id, doc, updatedAt: now },
      index(id),
    );
    return { mailId: mail.id, recorded: true };
  });
}

import { CmsError } from "@tanstack/cms-core";
import { commitDocument, getStorage, systemContext } from "@tanstack/cms-core/server";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { opaqueReferenceSchema } from "./incoming-model.ts";
import { assertNoContactWebhook, contactView } from "./contacts.ts";

export const setContactOwnerInput = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  ownerRef: opaqueReferenceSchema(128).nullable(),
});

export async function setContactOwner(
  siteId: string,
  actor: string,
  input: z.output<typeof setContactOwnerInput>,
  resolve: (ref: string) => Promise<string | undefined>,
) {
  assertNoContactWebhook();
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Contact ownership requires writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "Contact ownership requires collection locking.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    await tx.lockCollection(contactCollection.name);
    const record = await tx.getDocument(contactCollection.name, input.id);
    if (!record || record.deletedAt || record.doc.siteId !== siteId) {
      throw new CmsError("Contact not found.", "NOT_FOUND");
    }
    if (record.doc._revision !== input.revision) {
      throw new CmsError("Contact changed. Reload before assigning.", "CONFLICT", {
        reason: "STALE_REVISION",
      });
    }
    let ownerId = "";
    if (input.ownerRef !== null) {
      try {
        ownerId = opaqueReferenceSchema(128).parse(await resolve(input.ownerRef));
      } catch {
        throw new CmsError("Staff owner is unavailable for assignment.", "FORBIDDEN");
      }
    }
    const { id: _id, revision: _revision, ...details } = contactView(record.id, record.doc);
    const now = new Date().toISOString();
    const doc = await commitDocument(
      contactCollection.name,
      input.id,
      {
        ...details,
        siteId,
        ...(typeof record.doc.aliasSearch === "string"
          ? { aliasSearch: record.doc.aliasSearch }
          : null),
        ownerId,
        ownerAssignedAt: now,
        ownerAssignedBy: actor,
        published: false,
      },
      {
        actor,
        expectedRevision: input.revision,
        expectedPendingVersion: 0,
        ctx: systemContext("Authorized CRM contact ownership assignment"),
      },
    );
    return contactView(input.id, doc);
  });
}

import { CmsError } from "@tanstack/cms-core";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { getStorage } from "@tanstack/cms-core/server";
import { contactCollection } from "./definition.ts";
import { portalGrantCollection } from "./incoming-model.ts";
import { portalPolicyCollection, portalPolicyInput } from "./portal-policy-model.ts";
import {
  policyInTransaction,
  putPortalPolicy,
  revokePortalGrantsInTransaction,
} from "./portal-policy-store.ts";

async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Portal policy requires writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Portal policy locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      portalGrantCollection.name,
      portalPolicyCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
export async function getPortalPolicy(site: string) {
  return transaction(async (tx) => {
    const { revision, allowedStatuses } = await policyInTransaction(tx, site);
    return { revision, allowedStatuses };
  });
}
export async function updatePortalPolicy(site: string, actor: string, input: unknown) {
  const data = portalPolicyInput.parse(input);
  return transaction(async (tx) => {
    const policy = await putPortalPolicy(tx, site, actor, data);
    if (policy.allowedStatuses !== null) {
      await revokePortalGrantsInTransaction(tx, site, actor, async (id) => {
        const contact = await tx.getDocument(contactCollection.name, id);
        return (
          !contact ||
          Boolean(contact.deletedAt || contact.doc.deletedAt) ||
          contact.doc.siteId !== site ||
          typeof contact.doc.status !== "string" ||
          !policy.allowedStatuses!.includes(contact.doc.status)
        );
      });
    }
    return policy;
  });
}

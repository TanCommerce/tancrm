import { CmsError } from "@tanstack/cms-core";
import type { StorageOps } from "@tanstack/cms-core/storage";
import type { z } from "zod";
import { portalGrantCollection, portalGrantSchema } from "./incoming-model.ts";
import { portalPolicyCollection, portalPolicyInput } from "./portal-policy-model.ts";

const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
export async function policyInTransaction(tx: StorageOps, site: string) {
  const result = await tx.queryDocuments({
    collections: [portalPolicyCollection.name],
    where: [{ field: "siteId", value: site, scalar: true }],
    limit: 2,
  });
  if (result.items.length > 1) {
    throw new CmsError("Portal policy conflicts.", "CONFLICT");
  }
  const row = result.items[0];
  if (!row) {
    return { id: undefined, revision: 0, allowedStatuses: null };
  }
  const parsed = portalPolicyInput.parse({
    revision: row.doc._revision,
    allowedStatuses: row.doc.allowedStatuses,
  });
  return { id: row.id, ...parsed };
}
export async function statusAllowed(tx: StorageOps, site: string, status: unknown) {
  const policy = await policyInTransaction(tx, site);
  return (
    typeof status === "string" &&
    (policy.allowedStatuses === null || policy.allowedStatuses.includes(status))
  );
}
/** Caller holds the grant collection lock and any locks used by the predicate. */
export async function revokePortalGrantsInTransaction(
  tx: StorageOps,
  site: string,
  actor: string,
  shouldRevoke: (contactId: string) => boolean | Promise<boolean>,
) {
  const grants: Array<{ id: string; doc: Record<string, unknown> }> = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [portalGrantCollection.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "state", value: "active", scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    grants.push(...page.items);
    if (grants.length > 100_000) {
      throw new CmsError("Portal grant limit exceeded.", "CONFLICT");
    }
    if (page.items.length < 1000) {
      break;
    }
  }
  const now = new Date().toISOString();
  for (const row of grants) {
    const grant = portalGrantSchema.parse({ ...row.doc, id: row.id });
    if (!(await shouldRevoke(grant.contactId))) {
      continue;
    }
    const revoked = portalGrantSchema.parse({
      ...grant,
      state: "revoked",
      revokedAt: now,
      revokedBy: actor,
    });
    const { id, ...doc } = revoked;
    await tx.putDocument(
      { collection: portalGrantCollection.name, id, doc, updatedAt: now },
      index(id),
    );
  }
}
export async function putPortalPolicy(
  tx: StorageOps,
  site: string,
  actor: string,
  input: z.input<typeof portalPolicyInput>,
) {
  const data = portalPolicyInput.parse(input);
  const current = await policyInTransaction(tx, site);
  if (current.revision !== data.revision) {
    throw new CmsError("Portal policy changed.", "CONFLICT");
  }
  const id = current.id ?? crypto.randomUUID();
  const now = new Date().toISOString();
  await tx.putDocument(
    {
      collection: portalPolicyCollection.name,
      id,
      doc: {
        siteId: site,
        allowedStatuses: data.allowedStatuses,
        updatedBy: actor,
        _revision: current.revision + 1,
        _updatedAt: now,
      },
      updatedAt: now,
    },
    index(id),
  );
  return { revision: current.revision + 1, allowedStatuses: data.allowedStatuses };
}

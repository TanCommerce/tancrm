import { CmsError } from "@tanstack/cms-core";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { assertFeatureEnabled } from "./feature-controls.ts";
import {
  opaqueReferenceSchema,
  portalGrantCollection,
  portalGrantSchema,
} from "./incoming-model.ts";
import { statusAllowed } from "./portal-policy-store.ts";

export const portalIdentitySchema = z.strictObject({
  siteId: z.string().min(1).max(255),
  principalId: opaqueReferenceSchema(128),
  grantId: z.uuid(),
});
export type PortalIdentityVerifier = (
  request: Request,
) =>
  | z.input<typeof portalIdentitySchema>
  | undefined
  | Promise<z.input<typeof portalIdentitySchema> | undefined>;
export const portalDenied = () => new CmsError("Portal access denied.", "FORBIDDEN");
export async function assertPortalContact(tx: StorageOps, site: string, id: string) {
  await assertFeatureEnabled(site, "portal", tx);
  const contact = await tx.getDocument(contactCollection.name, id);
  if (
    !contact ||
    contact.deletedAt ||
    contact.doc.deletedAt ||
    contact.doc.siteId !== site ||
    !(await statusAllowed(tx, site, contact.doc.status))
  ) {
    throw portalDenied();
  }
  return contact;
}
/** Caller holds contact, grant, policy and feature-control locks. */
export async function authorizePortalInTransaction(
  tx: StorageOps,
  proof: z.output<typeof portalIdentitySchema>,
) {
  const row = await tx.getDocument(portalGrantCollection.name, proof.grantId);
  if (!row || row.deletedAt) {
    throw portalDenied();
  }
  const parsed = portalGrantSchema.safeParse({ ...row.doc, id: row.id });
  if (
    !parsed.success ||
    parsed.data.state !== "active" ||
    parsed.data.siteId !== proof.siteId ||
    parsed.data.principalId !== proof.principalId
  ) {
    throw portalDenied();
  }
  const contact = await assertPortalContact(tx, proof.siteId, parsed.data.contactId);
  return { grant: parsed.data, contact };
}

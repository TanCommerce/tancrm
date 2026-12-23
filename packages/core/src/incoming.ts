import { consentAddressHash, consentEmail } from "./consent-address.ts";
import { assertPortalContact } from "./portal-access.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { createHash } from "node:crypto";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentIndex, DocumentRecord, StorageOps } from "@tanstack/cms-core/storage";
import {
  activityCollection,
  activitySchema,
  identityLinkSchema,
  identityLinkCollection,
  incomingCollection,
  incomingSchema,
  marketingConsentCollection,
  marketingConsentEventSchema,
  portalGrantCollection,
  portalGrantSchema,
  sourceContextSchema,
} from "./incoming-model.ts";
import type {
  Activity,
  IncomingEnvelope,
  IdentityLink,
  VerifiedIdentityProof,
  Incoming,
  SourceContext,
  MarketingConsentEvent,
  VerifiedMarketingConsent,
  PortalGrant,
} from "./incoming-model.ts";
import { contactCollection } from "./definition.ts";

export type { IncomingEnvelope } from "./incoming-model.ts";

export interface IncomingReceipt {
  disposition: Incoming["disposition"];
  reason: Incoming["reason"];
  replayed: boolean;
}

export type IncomingListRow = Pick<
  Incoming,
  | "id"
  | "sourceId"
  | "instanceId"
  | "itemKey"
  | "activityKind"
  | "summary"
  | "receivedAt"
  | "reason"
  | "disposition"
>;

export type IncomingDetail = Omit<Incoming, "siteId" | "payloadDigest" | "activityId">;

function privateIndex(id: string): DocumentIndex {
  return {
    published: false,
    locale: "en",
    slug: null,
    title: id,
    publishAt: null,
    unpublishAt: null,
    deletedAt: null,
  };
}

function canonicalValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalValue);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value)
        .sort(([left], [right]) => left.localeCompare(right))
        .map(([key, child]) => [key, canonicalValue(child)]),
    );
  }
  return value;
}

function payloadDigest(source: SourceContext, envelope: IncomingEnvelope) {
  const value = {
    source,
    item: {
      ...envelope,
      additionalSubjects: [...(envelope.additionalSubjects ?? [])].sort(),
    },
  };
  return createHash("sha256")
    .update(JSON.stringify(canonicalValue(value)))
    .digest("hex");
}

function assertStorage(storage: Awaited<ReturnType<typeof getStorage>>) {
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Incoming CRM activity requires writable atomic CMS Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
}

async function queryMatches(
  tx: StorageOps,
  collection: string,
  values: Array<[string, string]>,
  options?: { includeDeleted?: boolean; limit?: number },
) {
  return tx.queryDocuments({
    collections: [collection],
    ...(options?.includeDeleted ? { includeDeleted: true } : null),
    where: values.map(([field, value]) => ({ field, value, scalar: true })),
    sort: { field: "id", dir: "asc" },
    limit: options?.limit ?? 50,
  });
}

async function findLinks(tx: StorageOps, source: SourceContext, subjects: Array<string>) {
  const links = new Map<string, Array<IdentityLink>>();
  for (const subject of subjects) {
    const scope = [
      ["siteId", source.siteId],
      ["sourceId", source.sourceId],
      ["instanceId", source.instanceId],
      ["subject", subject],
    ] as Array<[string, string]>;
    const active = await queryMatches(
      tx,
      identityLinkCollection.name,
      [...scope, ["state", "active"]],
      {
        limit: 2,
      },
    );
    const revoked = await queryMatches(
      tx,
      identityLinkCollection.name,
      [...scope, ["state", "revoked"]],
      { limit: 1 },
    );
    links.set(
      subject,
      [...active.items, ...revoked.items].map((row) => identityLinkRecord(row.id, row.doc)),
    );
  }
  return links;
}

function identityLinkRecord(id: string, doc: Record<string, unknown>) {
  return identityLinkSchema.parse({ id, ...doc });
}

function incomingRecord(id: string, doc: Record<string, unknown>): Incoming {
  return incomingSchema.parse({ id, ...doc });
}

function incomingDetail(item: Incoming): IncomingDetail {
  const {
    siteId: _siteId,
    payloadDigest: _payloadDigest,
    activityId: _activityId,
    ...detail
  } = item;
  return detail;
}

function incomingListRow(item: Incoming): IncomingListRow {
  return {
    id: item.id,
    sourceId: item.sourceId,
    instanceId: item.instanceId,
    itemKey: item.itemKey,
    activityKind: item.activityKind,
    summary: item.summary,
    receivedAt: item.receivedAt,
    reason: item.reason,
    disposition: item.disposition,
  };
}

function notFound() {
  return new CmsError("Incoming item not found.", "NOT_FOUND");
}

function forbiddenReview() {
  return new CmsError("CRM staff access required.", "FORBIDDEN");
}

export async function listIncoming(
  siteId: string,
  options: { offset: number; limit: number },
): Promise<{ items: Array<IncomingListRow>; hasMore: boolean }> {
  const storage = await getStorage();
  assertStorage(storage);
  const result = await storage.queryDocuments({
    collections: [incomingCollection.name],
    where: [
      { field: "siteId", value: siteId, scalar: true },
      { field: "disposition", value: "pending", scalar: true },
    ],
    sort: { field: "receivedAt", dir: "desc" },
    offset: options.offset,
    limit: options.limit + 1,
  });
  const page = result.items
    .slice(0, options.limit)
    .map(({ id, doc }) => incomingListRow(incomingRecord(id, doc)));
  return { items: page, hasMore: result.items.length > options.limit };
}

export async function getIncoming(siteId: string, id: string): Promise<IncomingDetail> {
  const storage = await getStorage();
  assertStorage(storage);
  const record = await storage.getDocument(incomingCollection.name, id);
  if (!record || record.doc.siteId !== siteId) {
    throw notFound();
  }
  return incomingDetail(incomingRecord(record.id, record.doc));
}

export interface IncomingReviewDecisionInput {
  id: string;
  action: "link" | "dismiss";
  contactId?: string;
  reason?: string;
}

export async function resolveIncoming(
  siteId: string,
  actor: string,
  input: IncomingReviewDecisionInput,
  isSourceActive: (scope: SourceContext, tx: StorageOps) => Promise<boolean>,
  transactionContext?: StorageOps,
): Promise<IncomingDetail> {
  const storage = await getStorage();
  assertStorage(storage);
  const execute = async (tx: StorageOps) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "Incoming CRM review requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const collection of [
      activityCollection.name,
      contactCollection.name,
      identityLinkCollection.name,
      incomingCollection.name,
    ].sort()) {
      await tx.lockCollection(collection);
    }

    const record = await tx.getDocument(incomingCollection.name, input.id);
    if (!record || record.doc.siteId !== siteId) {
      throw notFound();
    }
    const item = incomingRecord(record.id, record.doc);
    const source: SourceContext = sourceContextSchema.parse({
      siteId: item.siteId,
      sourceId: item.sourceId,
      instanceId: item.instanceId,
      state: "active",
    });
    if (!(await isSourceActive(source, tx))) {
      throw forbiddenReview();
    }

    const links = await findLinks(tx, source, [item.subject, ...item.additionalSubjects]);
    for (const subject of [item.subject, ...item.additionalSubjects]) {
      const subjectLinks = links.get(subject) ?? [];
      const activeLinks = subjectLinks.filter((link) => link.state === "active");
      if (activeLinks.length > 1 || (activeLinks.length === 0 && subjectLinks.length > 0)) {
        throw forbiddenReview();
      }
      const activeLink = activeLinks[0];
      if (activeLink) {
        const linkedContact = await tx.getDocument(contactCollection.name, activeLink.contactId);
        if (
          !linkedContact ||
          linkedContact.deletedAt ||
          (linkedContact.doc.siteId && linkedContact.doc.siteId !== siteId)
        ) {
          throw forbiddenReview();
        }
      }
    }

    const reason = input.reason?.trim() || undefined;
    if (item.reviewDecision) {
      const sameDecision =
        item.reviewDecision.action === input.action &&
        item.reviewDecision.contactId === input.contactId &&
        item.reviewDecision.reason === reason;
      if (sameDecision) {
        return incomingDetail(item);
      }
      throw new CmsError("Incoming item already has a different review decision.", "CONFLICT");
    }
    if (item.disposition !== "pending") {
      throw new CmsError("Incoming item is no longer pending review.", "CONFLICT");
    }

    const reviewDecision = {
      action: input.action,
      actor,
      at: new Date().toISOString(),
      ...(input.action === "link" && input.contactId ? { contactId: input.contactId } : null),
      ...(reason ? { reason } : null),
    } as const;

    if (input.action === "dismiss") {
      const updated = incomingSchema.parse({ ...item, disposition: "dismissed", reviewDecision });
      const { id, ...doc } = updated;
      await putRecord(tx, incomingCollection.name, id, doc, reviewDecision.at);
      return incomingDetail(updated);
    }

    if (!input.contactId) {
      throw new CmsError("A contact is required for this decision.", "VALIDATION_FAILED");
    }
    const contact = await tx.getDocument(contactCollection.name, input.contactId);
    if (
      !contact ||
      contact.deletedAt ||
      (source.sourceId === "native-form" && contact.doc.siteId !== siteId) ||
      (contact.doc.siteId && contact.doc.siteId !== siteId)
    ) {
      throw new CmsError("Contact not found.", "NOT_FOUND");
    }
    const activityId = crypto.randomUUID();
    const updated = incomingSchema.parse({
      ...item,
      disposition: "linked",
      activityId,
      reviewDecision,
    });
    const activity: Activity = activitySchema.parse({
      id: activityId,
      siteId: item.siteId,
      sourceId: item.sourceId,
      instanceId: item.instanceId,
      incomingId: item.id,
      contactId: contact.id,
      activityKind: item.activityKind,
      summary: item.summary,
      occurredAt: item.occurredAt ?? item.receivedAt,
      receivedAt: item.receivedAt,
    });
    const { id: updatedId, ...updatedDoc } = updated;
    await putRecord(tx, incomingCollection.name, updatedId, updatedDoc, reviewDecision.at);
    const { id: activityRecordId, ...activityDoc } = activity;
    await putRecord(tx, activityCollection.name, activityRecordId, activityDoc, reviewDecision.at);
    return incomingDetail(updated);
  };
  return transactionContext ? execute(transactionContext) : storage.transaction(execute);
}

export async function createIdentityLink(
  source: SourceContext,
  proof: VerifiedIdentityProof,
  contactId: string,
  actor: string,
  isSourceActive: (scope: SourceContext) => Promise<boolean>,
  transactionContext?: StorageOps,
): Promise<IdentityLink> {
  const storage = await getStorage();
  assertStorage(storage);
  const execute = async (tx: StorageOps) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "CRM identity binding requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const collection of [contactCollection.name, identityLinkCollection.name].sort()) {
      await tx.lockCollection(collection);
    }
    if (!(await isSourceActive(source))) {
      throw forbiddenReview();
    }
    const contact = await tx.getDocument(contactCollection.name, contactId);
    if (
      !contact ||
      contact.deletedAt ||
      (contact.doc.siteId && contact.doc.siteId !== source.siteId)
    ) {
      throw new CmsError("Contact not found.", "NOT_FOUND");
    }

    const links = await findLinks(tx, source, [proof.subject]);
    const active = (links.get(proof.subject) ?? []).filter((link) => link.state === "active");
    if (active.length > 1) {
      throw new CmsError("Source identity already has conflicting bindings.", "CONFLICT");
    }
    const existing = active[0];
    if (existing) {
      if (existing.contactId !== contactId) {
        throw new CmsError("Source identity already belongs to another contact.", "CONFLICT");
      }
      const existingContact = await tx.getDocument(contactCollection.name, existing.contactId);
      if (
        !existingContact ||
        existingContact.deletedAt ||
        (existingContact.doc.siteId && existingContact.doc.siteId !== source.siteId)
      ) {
        throw new CmsError("Source identity cannot be reused.", "CONFLICT");
      }
      return existing;
    }

    const createdAt = new Date().toISOString();
    const link = identityLinkSchema.parse({
      id: crypto.randomUUID(),
      siteId: source.siteId,
      sourceId: source.sourceId,
      instanceId: source.instanceId,
      subject: proof.subject,
      contactId,
      proofType: proof.proofType,
      verifierId: proof.verifierId,
      verifiedAt: proof.verifiedAt,
      state: "active",
      createdAt,
      createdBy: actor,
    });
    const { id, ...doc } = link;
    await putRecord(tx, identityLinkCollection.name, id, doc, createdAt);
    return link;
  };
  return transactionContext ? execute(transactionContext) : storage.transaction(execute);
}

export async function revokeIdentityLink(
  siteId: string,
  id: string,
  actor: string,
  transactionContext?: StorageOps,
): Promise<IdentityLink> {
  const storage = await getStorage();
  assertStorage(storage);
  const execute = async (tx: StorageOps) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "CRM identity binding requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const collection of [contactCollection.name, identityLinkCollection.name].sort()) {
      await tx.lockCollection(collection);
    }
    const record = await tx.getDocument(identityLinkCollection.name, id);
    if (!record || record.doc.siteId !== siteId) {
      throw notFound();
    }
    const existing = identityLinkRecord(record.id, record.doc);
    if (existing.state === "revoked") {
      return existing;
    }
    const revokedAt = new Date().toISOString();
    const revoked = identityLinkSchema.parse({
      ...existing,
      state: "revoked",
      revokedAt,
      revokedBy: actor,
    });
    const { id: recordId, ...doc } = revoked;
    await putRecord(tx, identityLinkCollection.name, recordId, doc, revokedAt);
    return revoked;
  };
  return transactionContext ? execute(transactionContext) : storage.transaction(execute);
}

function crmRecordNotFound() {
  return new CmsError("CRM record not found.", "NOT_FOUND");
}

function portalGrantRecord(id: string, doc: Record<string, unknown>): PortalGrant {
  return portalGrantSchema.parse({ id, ...doc });
}

function marketingConsentRecord(id: string, doc: Record<string, unknown>): MarketingConsentEvent {
  return marketingConsentEventSchema.parse({ id, ...doc });
}

async function requireActiveContact(tx: StorageOps, siteId: string, contactId: string) {
  const contact = await tx.getDocument(contactCollection.name, contactId);
  if (!contact || contact.deletedAt || (contact.doc.siteId && contact.doc.siteId !== siteId)) {
    throw crmRecordNotFound();
  }
}

export async function listPortalGrants(
  siteId: string,
  options: { contactId: string; offset: number; limit: number },
): Promise<{ items: Array<PortalGrant>; hasMore: boolean }> {
  const storage = await getStorage();
  assertStorage(storage);
  const contact = await storage.getDocument(contactCollection.name, options.contactId);
  if (!contact || contact.deletedAt || (contact.doc.siteId && contact.doc.siteId !== siteId)) {
    throw crmRecordNotFound();
  }
  const result = await storage.queryDocuments({
    collections: [portalGrantCollection.name],
    where: [
      { field: "siteId", value: siteId, scalar: true },
      { field: "contactId", value: options.contactId, scalar: true },
    ],
    sort: { field: "createdAt", dir: "desc" },
    offset: options.offset,
    limit: options.limit + 1,
  });
  return {
    items: result.items.slice(0, options.limit).map(({ id, doc }) => portalGrantRecord(id, doc)),
    hasMore: result.items.length > options.limit,
  };
}

export async function createPortalGrant(
  siteId: string,
  contactId: string,
  principalId: string,
  actor: string,
): Promise<PortalGrant> {
  const storage = await getStorage();
  assertStorage(storage);
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "CRM grant storage requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const collection of [
      contactCollection.name,
      portalGrantCollection.name,
      portalPolicyCollection.name,
      featureControlsCollection.name,
    ].sort()) {
      await tx.lockCollection(collection);
    }
    await assertPortalContact(tx, siteId, contactId);
    const rows = await queryMatches(tx, portalGrantCollection.name, [
      ["siteId", siteId],
      ["principalId", principalId],
      ["state", "active"],
    ]);
    const active = rows.items.map(({ id, doc }) => portalGrantRecord(id, doc));
    if (active.length > 1) {
      throw new CmsError("Portal grant state is conflicting.", "CONFLICT");
    }
    if (active[0]?.contactId === contactId) {
      return active[0];
    }
    if (active[0]) {
      throw new CmsError("Portal principal is already assigned.", "CONFLICT");
    }

    const createdAt = new Date().toISOString();
    const parsed = portalGrantSchema.safeParse({
      id: crypto.randomUUID(),
      siteId,
      contactId,
      principalId,
      state: "active",
      createdAt,
      createdBy: actor,
    });
    if (!parsed.success) {
      throw new CmsError("Portal principal could not be verified.", "FORBIDDEN");
    }
    const { id, ...doc } = parsed.data;
    await putRecord(tx, portalGrantCollection.name, id, doc, createdAt);
    return parsed.data;
  });
}

export async function revokePortalGrant(
  siteId: string,
  id: string,
  actor: string,
): Promise<PortalGrant> {
  const storage = await getStorage();
  assertStorage(storage);
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "CRM grant storage requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const collection of [contactCollection.name, portalGrantCollection.name].sort()) {
      await tx.lockCollection(collection);
    }
    const stored = await tx.getDocument(portalGrantCollection.name, id);
    if (!stored || stored.doc.siteId !== siteId) {
      throw crmRecordNotFound();
    }
    const grant = portalGrantRecord(stored.id, stored.doc);
    await requireActiveContact(tx, siteId, grant.contactId);
    if (grant.state === "revoked") {
      return grant;
    }
    const revokedAt = new Date().toISOString();
    const revoked = portalGrantSchema.parse({
      ...grant,
      state: "revoked",
      revokedAt,
      revokedBy: actor,
    });
    const { id: recordId, ...doc } = revoked;
    await putRecord(tx, portalGrantCollection.name, recordId, doc, revokedAt);
    return revoked;
  });
}

export interface RecordMarketingConsentInput {
  contactId: string;
  eventKey: string;
  purpose: string;
  channel: string;
  decision: MarketingConsentEvent["decision"];
  occurredAt: string;
  evidenceRef: string;
  email?: string;
}

export async function listMarketingConsentEvents(
  siteId: string,
  options: { contactId: string; offset: number; limit: number },
): Promise<{ items: Array<MarketingConsentEvent>; hasMore: boolean }> {
  const storage = await getStorage();
  assertStorage(storage);
  const contact = await storage.getDocument(contactCollection.name, options.contactId);
  if (!contact || contact.deletedAt || (contact.doc.siteId && contact.doc.siteId !== siteId)) {
    throw crmRecordNotFound();
  }
  const result = await storage.queryDocuments({
    collections: [marketingConsentCollection.name],
    where: [
      { field: "siteId", value: siteId, scalar: true },
      { field: "contactId", value: options.contactId, scalar: true },
    ],
    sort: { field: "occurredAt", dir: "desc" },
    offset: options.offset,
    limit: options.limit + 1,
  });
  return {
    items: result.items
      .slice(0, options.limit)
      .map(({ id, doc }) => marketingConsentRecord(id, doc)),
    hasMore: result.items.length > options.limit,
  };
}

export async function recordMarketingConsent(
  siteId: string,
  actor: string,
  input: RecordMarketingConsentInput,
  transactionContext?: StorageOps,
): Promise<MarketingConsentEvent> {
  const storage = await getStorage();
  assertStorage(storage);
  const execute = async (tx: StorageOps) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "CRM consent storage requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const collection of [contactCollection.name, marketingConsentCollection.name].sort()) {
      await tx.lockCollection(collection);
    }
    await requireActiveContact(tx, siteId, input.contactId);
    const { email, ...event } = input;
    const addressHash = email
      ? consentAddressHash(siteId, input.contactId, consentEmail.parse(email))
      : undefined;
    const rows = await queryMatches(tx, marketingConsentCollection.name, [
      ["siteId", siteId],
      ["eventKey", input.eventKey],
    ]);
    const prior = rows.items[0];
    if (prior) {
      const existing = marketingConsentRecord(prior.id, prior.doc);
      const samePayload =
        existing.contactId === input.contactId &&
        existing.eventKey === input.eventKey &&
        existing.purpose === input.purpose &&
        existing.channel === input.channel &&
        existing.decision === input.decision &&
        existing.occurredAt === input.occurredAt &&
        existing.sourceId === "staff" &&
        existing.actorId === actor &&
        existing.evidenceRef === input.evidenceRef &&
        existing.addressHash === addressHash;
      if (!samePayload) {
        throw new CmsError("Consent event conflicts with its stored version.", "CONFLICT");
      }
      return existing;
    }

    if (email && input.decision === "granted") {
      const contact = await tx.getDocument(contactCollection.name, input.contactId);
      if (contact?.doc.email !== consentEmail.parse(email)) {
        throw new CmsError("Consent address changed.", "CONFLICT");
      }
    }
    const recordedAt = new Date().toISOString();
    const parsed = marketingConsentEventSchema.safeParse({
      ...event,
      ...(addressHash ? { addressHash } : null),
      id: crypto.randomUUID(),
      siteId,
      recordedAt,
      sourceId: "staff",
      actorId: actor,
    });
    if (!parsed.success) {
      throw new CmsError("Consent event is invalid.", "BAD_REQUEST");
    }
    const { id, ...doc } = parsed.data;
    await putRecord(tx, marketingConsentCollection.name, id, doc, recordedAt);
    return parsed.data;
  };
  return transactionContext ? execute(transactionContext) : storage.transaction(execute);
}

export async function recordSourceMarketingConsent(
  source: SourceContext,
  input: VerifiedMarketingConsent,
  isSourceActive: (scope: SourceContext) => Promise<boolean>,
): Promise<MarketingConsentEvent> {
  const storage = await getStorage();
  assertStorage(storage);
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "CRM consent storage requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const collection of [
      contactCollection.name,
      identityLinkCollection.name,
      marketingConsentCollection.name,
    ].sort()) {
      await tx.lockCollection(collection);
    }
    if (!(await isSourceActive(source))) {
      throw new CmsError("Incoming source request could not be verified.", "FORBIDDEN");
    }
    const links = await findLinks(tx, source, [input.subject]);
    const active = (links.get(input.subject) ?? []).filter((link) => link.state === "active");
    if (active.length !== 1) {
      throw new CmsError("Incoming source request could not be verified.", "FORBIDDEN");
    }
    const contactId = active[0]?.contactId;
    if (!contactId) {
      throw new CmsError("Incoming source request could not be verified.", "FORBIDDEN");
    }
    await requireActiveContact(tx, source.siteId, contactId);

    const addressHash = input.email
      ? consentAddressHash(source.siteId, contactId, input.email)
      : undefined;
    const namespacedKey = `source-${createHash("sha256")
      .update(JSON.stringify([source.sourceId, source.instanceId, input.eventKey]))
      .digest("hex")}`;
    const rows = await queryMatches(tx, marketingConsentCollection.name, [
      ["siteId", source.siteId],
      ["eventKey", namespacedKey],
    ]);
    const prior = rows.items[0];
    if (prior) {
      const existing = marketingConsentRecord(prior.id, prior.doc);
      const samePayload =
        existing.contactId === contactId &&
        existing.purpose === input.purpose &&
        existing.channel === input.channel &&
        existing.decision === input.decision &&
        existing.occurredAt === input.occurredAt &&
        existing.sourceId === source.sourceId &&
        existing.actorId === undefined &&
        existing.evidenceRef === input.evidenceRef &&
        existing.addressHash === addressHash;
      if (!samePayload) {
        throw new CmsError("Consent event conflicts with its stored version.", "CONFLICT");
      }
      return existing;
    }

    const recordedAt = new Date().toISOString();
    const parsed = marketingConsentEventSchema.safeParse({
      id: crypto.randomUUID(),
      siteId: source.siteId,
      contactId,
      eventKey: namespacedKey,
      purpose: input.purpose,
      channel: input.channel,
      decision: input.decision,
      occurredAt: input.occurredAt,
      recordedAt,
      sourceId: source.sourceId,
      evidenceRef: input.evidenceRef,
      ...(addressHash ? { addressHash } : null),
    });
    if (!parsed.success) {
      throw new CmsError("Consent event is invalid.", "BAD_REQUEST");
    }
    const { id, ...doc } = parsed.data;
    await putRecord(tx, marketingConsentCollection.name, id, doc, recordedAt);
    return parsed.data;
  });
}

async function findEmailMatches(tx: StorageOps, email: string) {
  return tx.queryDocuments({
    collections: [contactCollection.name],
    where: [
      {
        or: [
          { field: "email", value: email, scalar: true },
          { field: "aliases", value: email },
        ],
      },
    ],
    sort: { field: "id", dir: "asc" },
    limit: 50,
  });
}

export async function classifyIncoming(
  tx: StorageOps,
  source: SourceContext,
  envelope: IncomingEnvelope,
): Promise<{ contactId?: string; reason: Incoming["reason"] }> {
  const allSubjects = [envelope.subject, ...(envelope.additionalSubjects ?? [])];
  const links = await findLinks(tx, source, allSubjects);
  const activeForPrimary = (links.get(envelope.subject) ?? []).filter(
    (link) => link.state === "active",
  );

  if (activeForPrimary.length > 1) {
    return { reason: "ambiguous" };
  }
  const primary = activeForPrimary[0];
  if (!primary) {
    const hasRevoked = (links.get(envelope.subject) ?? []).some((link) => link.state === "revoked");
    if (hasRevoked) {
      return { reason: "revoked" };
    }
    if ((envelope.additionalSubjects?.length ?? 0) > 0) {
      return { reason: "ambiguous" };
    }
    if (envelope.email && (await findEmailMatches(tx, envelope.email)).items.length > 0) {
      return { reason: "email-only" };
    }
    return { reason: "unbound" };
  }

  const contactId = primary.contactId;
  const contact = await tx.getDocument(contactCollection.name, contactId);
  if (
    !contact ||
    contact.deletedAt ||
    (contact.doc.siteId && contact.doc.siteId !== source.siteId)
  ) {
    return { reason: "revoked" };
  }

  if ((envelope.additionalSubjects?.length ?? 0) > 0) {
    const additional = (envelope.additionalSubjects ?? []).flatMap((subject) =>
      (links.get(subject) ?? []).filter((link) => link.state === "active"),
    );
    if (additional.some((link) => link.contactId !== contactId)) {
      return { reason: "contradictory" };
    }
    return { reason: "ambiguous" };
  }

  if (envelope.email) {
    const matches = (await findEmailMatches(tx, envelope.email)).items;
    if (matches.some((row) => row.id !== contactId)) {
      return { reason: "contradictory" };
    }
  }
  return { contactId, reason: "verified" };
}

async function putRecord(
  tx: StorageOps,
  collection: string,
  id: string,
  record: DocumentRecord["doc"],
  now: string,
) {
  await tx.putDocument({ collection, id, doc: record, updatedAt: now }, privateIndex(id));
}

export async function acceptIncoming(
  source: SourceContext,
  envelope: IncomingEnvelope,
  isSourceActive: (scope: SourceContext, tx: StorageOps) => Promise<boolean>,
  options: { lockCollections?: Array<string>; unverified?: boolean; transaction?: StorageOps } = {},
): Promise<IncomingReceipt> {
  const storage = await getStorage();
  assertStorage(storage);
  const digest = payloadDigest(source, envelope);
  const now = new Date().toISOString();
  const execute = async (tx: StorageOps) => {
    if (!tx.lockCollection) {
      throw new CmsError(
        "Incoming CRM activity requires collection locks.",
        "STORAGE_CAPABILITY_MISSING",
      );
    }
    for (const collection of [
      contactCollection.name,
      identityLinkCollection.name,
      incomingCollection.name,
      ...(options.lockCollections ?? []),
    ]
      .filter((name, index, all) => all.indexOf(name) === index)
      .sort()) {
      await tx.lockCollection(collection);
    }
    let sourceActive: boolean;
    try {
      sourceActive = await isSourceActive(source, tx);
    } catch {
      sourceActive = false;
    }
    if (!sourceActive) {
      throw new CmsError("Incoming source request could not be verified.", "FORBIDDEN");
    }

    const existing = await queryMatches(tx, incomingCollection.name, [
      ["siteId", source.siteId],
      ["sourceId", source.sourceId],
      ["instanceId", source.instanceId],
      ["itemKey", envelope.itemKey],
    ]);
    const prior = existing.items[0];
    if (prior) {
      const item = incomingRecord(prior.id, prior.doc);
      if (item.payloadDigest !== digest) {
        throw new CmsError("Source item conflicts with its stored version.", "CONFLICT", {
          reason: "ITEM_CONFLICT",
        });
      }
      return { disposition: item.disposition, reason: item.reason, replayed: true };
    }

    const match: { contactId?: string; reason: Incoming["reason"] } = options.unverified
      ? { reason: "unbound" as const }
      : await classifyIncoming(tx, source, envelope);
    const id = crypto.randomUUID();
    const activityId = match.contactId ? crypto.randomUUID() : undefined;
    const receivedAt = now;
    const item = incomingSchema.parse({
      id,
      siteId: source.siteId,
      sourceId: source.sourceId,
      instanceId: source.instanceId,
      itemKey: envelope.itemKey,
      subject: envelope.subject,
      additionalSubjects: envelope.additionalSubjects ?? [],
      ...(envelope.email ? { email: envelope.email } : null),
      activityKind: envelope.activityKind,
      summary: envelope.summary,
      ...(envelope.occurredAt ? { occurredAt: envelope.occurredAt } : null),
      payloadDigest: digest,
      disposition: match.contactId ? "linked" : "pending",
      reason: match.reason,
      ...(activityId ? { activityId } : null),
      receivedAt,
    });
    const { id: itemId, ...itemDoc } = item;
    await putRecord(tx, incomingCollection.name, itemId, itemDoc, now);

    if (match.contactId && activityId) {
      const activity: Activity = activitySchema.parse({
        id: activityId,
        siteId: source.siteId,
        sourceId: source.sourceId,
        instanceId: source.instanceId,
        incomingId: itemId,
        contactId: match.contactId,
        activityKind: envelope.activityKind,
        summary: envelope.summary,
        occurredAt: envelope.occurredAt ?? receivedAt,
        receivedAt,
      });
      const { id: recordId, ...activityDoc } = activity;
      await putRecord(tx, activityCollection.name, recordId, activityDoc, now);
    }
    return { disposition: item.disposition, reason: item.reason, replayed: false };
  };
  return options.transaction ? execute(options.transaction) : storage.transaction(execute);
}

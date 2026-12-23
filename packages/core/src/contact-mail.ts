import { effectiveEmailConsent } from "./consent-address.ts";
import { mailOpenCollection, mailOpenDocument } from "./mail-open-model.ts";
import { eventTemplateCollection } from "./event-mail-template-model.ts";
import { readEventMailTemplateInTransaction } from "./event-mail-templates.ts";
import { renderEventMail } from "./event-mail-renderer.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { contactMergeCollection } from "./contact-merge-model.ts";
import { getContactMailSuppressionInTransaction } from "./contact-mail-suppression.ts";
import { suppressionCollection } from "./contact-mail-suppression-model.ts";
import {
  marketingConsentCollection,
  marketingConsentEventSchema,
  opaqueReferenceSchema,
} from "./incoming-model.ts";
import {
  contactMailCollection,
  contactMailDocument,
  contactMailInput,
  contactMailListInput,
  contactMailTemplateInput,
} from "./contact-mail-model.ts";

const collection = contactMailCollection.name;
type Mail = z.output<typeof contactMailDocument>;
const conflict = () => new CmsError("Contact mail conflicts with its current state.", "CONFLICT");
const index = (id: string) => ({
  published: false,
  locale: "en",
  slug: null,
  title: id,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
async function transaction<T>(fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "Contact mail requires writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Contact mail locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      contactMergeCollection.name,
      suppressionCollection.name,
      marketingConsentCollection.name,
      eventTemplateCollection.name,
      mailOpenCollection.name,
      collection,
    ].sort()) {
      await tx.lockCollection(name);
    }
    return fn(tx);
  });
}
async function rows(tx: StorageOps, name: string, site: string, field?: string, value?: string) {
  const items: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [name],
      where: [
        { field: "siteId", value: site, scalar: true },
        ...(field && value ? [{ field, value, scalar: true }] : []),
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
async function persist(tx: StorageOps, id: string, doc: Mail) {
  await tx.putDocument(
    { collection, id, doc: z.record(z.string(), z.json()).parse(doc), updatedAt: doc.updatedAt },
    index(id),
  );
}
function view(id: string, doc: Mail) {
  return {
    id,
    contactId: doc.contactId,
    kind: doc.kind,
    purpose: doc.purpose,
    subject: doc.subject,
    state: doc.state,
    attempts: doc.attempts,
    createdAt: doc.createdAt,
    ...(doc.templateRevision !== undefined ? { templateRevision: doc.templateRevision } : null),
    ...(doc.reason ? { reason: doc.reason } : null),
    ...(doc.receipt ? { receipt: doc.receipt } : null),
  };
}
async function recipient(
  tx: StorageOps,
  site: string,
  input: { contactId: string; contactRevision: number },
) {
  const contact = await tx.getDocument(contactCollection.name, input.contactId);
  if (
    !contact ||
    contact.deletedAt ||
    contact.doc.siteId !== site ||
    contact.doc._revision !== input.contactRevision
  ) {
    return undefined;
  }
  const email = z.email().max(254).safeParse(contact.doc.email);
  return email.success ? email.data : undefined;
}
async function policy(
  tx: StorageOps,
  site: string,
  doc: Pick<Mail, "contactId" | "kind" | "purpose">,
  now: string,
) {
  const preference = await getContactMailSuppressionInTransaction(tx, site, doc.contactId);
  if (preference.suppressed) {
    return "suppressed" as const;
  }
  if (doc.kind === "transactional") {
    return undefined;
  }
  const events = (await rows(tx, marketingConsentCollection.name, site, "contactId", doc.contactId))
    .map((row) => marketingConsentEventSchema.parse({ ...row.doc, id: row.id }))
    .filter((event) => event.purpose === doc.purpose && event.channel === "email");
  const contact = await tx.getDocument(contactCollection.name, doc.contactId);
  const email =
    contact &&
    !contact.deletedAt &&
    contact.doc.siteId === site &&
    typeof contact.doc.email === "string"
      ? contact.doc.email
      : "";
  return effectiveEmailConsent(events, site, doc.contactId, email, doc.purpose ?? "", now)
    ? undefined
    : ("consent-required" as const);
}
export async function scheduleContactMail(
  site: string,
  actor: string,
  transport: string,
  input: z.input<typeof contactMailInput>,
) {
  const data = contactMailInput.parse(input);
  const transportId = opaqueReferenceSchema(128).parse(transport);
  return transaction(async (tx) => {
    const existing = await rows(tx, collection, site, "requestKey", data.requestKey);
    if (existing.length > 1) {
      throw conflict();
    }
    if (existing[0]) {
      const doc = contactMailDocument.parse(existing[0].doc);
      const prior = contactMailInput.parse({
        contactId: doc.contactId,
        contactRevision: doc.contactRevision,
        requestKey: doc.requestKey,
        kind: doc.kind,
        purpose: doc.purpose,
        subject: doc.subject,
        body: doc.body,
      });
      if (
        doc.templateRequestHash !== undefined ||
        doc.createdBy !== actor ||
        doc.transportId !== transportId ||
        JSON.stringify(prior) !== JSON.stringify(data)
      ) {
        throw conflict();
      }
      return view(existing[0].id, doc);
    }
    if (!(await recipient(tx, site, data))) {
      throw conflict();
    }
    const now = new Date().toISOString();
    if (await policy(tx, site, data, now)) {
      throw conflict();
    }
    const id = crypto.randomUUID();
    const doc = contactMailDocument.parse({
      ...data,
      siteId: site,
      transportId,
      createdBy: actor,
      createdAt: now,
      updatedAt: now,
      state: "pending",
      attempts: 0,
    });
    await persist(tx, id, doc);
    return view(id, doc);
  });
}
export async function scheduleTemplatedContactMail(
  site: string,
  actor: string,
  transport: string,
  input: z.input<typeof contactMailTemplateInput>,
) {
  const data = contactMailTemplateInput.parse(input);
  const transportId = opaqueReferenceSchema(128).parse(transport);
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(JSON.stringify(data)),
  );
  const requestHash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return transaction(async (tx) => {
    const existing = await rows(tx, collection, site, "requestKey", data.requestKey);
    if (existing.length > 1) {
      throw conflict();
    }
    if (existing[0]) {
      const doc = contactMailDocument.parse(existing[0].doc);
      if (
        doc.createdBy !== actor ||
        doc.transportId !== transportId ||
        doc.templateRequestHash !== requestHash
      ) {
        throw conflict();
      }
      return view(existing[0].id, doc);
    }
    if (!(await recipient(tx, site, data))) {
      throw conflict();
    }
    const contact = await tx.getDocument(contactCollection.name, data.contactId);
    const name = z.string().min(1).max(255).parse(contact?.doc.name);
    const template = await readEventMailTemplateInTransaction(tx, site, "contact-message");
    if (template.revision !== data.templateRevision) {
      throw conflict();
    }
    let rendered: { subject: string; body: string };
    try {
      rendered = renderEventMail("contact-message", template.template, {
        "contact.name": name,
        "message.content": data.content,
      });
    } catch {
      throw new CmsError("The contact mail template could not be rendered.", "BAD_REQUEST");
    }
    const now = new Date().toISOString();
    if (await policy(tx, site, data, now)) {
      throw conflict();
    }
    const id = crypto.randomUUID();
    const doc = contactMailDocument.parse({
      contactId: data.contactId,
      contactRevision: data.contactRevision,
      requestKey: data.requestKey,
      kind: data.kind,
      purpose: data.purpose,
      ...rendered,
      siteId: site,
      transportId,
      templateRevision: data.templateRevision,
      templateRequestHash: requestHash,
      createdBy: actor,
      createdAt: now,
      updatedAt: now,
      state: "pending",
      attempts: 0,
    });
    await persist(tx, id, doc);
    return view(id, doc);
  });
}
export async function listContactMail(site: string, input: z.input<typeof contactMailListInput>) {
  const data = contactMailListInput.parse(input);
  return transaction(async (tx) => {
    const contact = await tx.getDocument(contactCollection.name, data.contactId);
    if (!contact || contact.deletedAt || contact.doc.siteId !== site) {
      throw new CmsError("Contact not found.", "NOT_FOUND");
    }
    const observations = (
      await rows(tx, mailOpenCollection.name, site, "contactId", data.contactId)
    ).map((row) => mailOpenDocument.parse(row.doc));
    const summaries = new Map<string, { count: number; lastObservedAt: string }>();
    for (const observation of observations) {
      const previous = summaries.get(observation.mailId);
      summaries.set(observation.mailId, {
        count: (previous?.count ?? 0) + 1,
        lastObservedAt:
          !previous || Date.parse(observation.observedAt) > Date.parse(previous.lastObservedAt)
            ? observation.observedAt
            : previous.lastObservedAt,
      });
    }
    const items = (await rows(tx, collection, site, "contactId", data.contactId))
      .map((row) => {
        const summary = summaries.get(row.id);
        return {
          ...view(row.id, contactMailDocument.parse(row.doc)),
          openObservations: summary?.count ?? 0,
          ...(summary ? { lastObservedAt: summary.lastObservedAt } : null),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id.localeCompare(a.id));
    return {
      items: items.slice(data.offset, data.offset + data.limit),
      hasMore: items.length > data.offset + data.limit,
    };
  });
}
export type ContactMailProvider = {
  lookup(input: {
    siteId: string;
    effectKey: string;
    signal: AbortSignal;
  }): Promise<
    { state: "absent" | "unknown" } | { state: "accepted" | "delivered"; receipt: string }
  >;
  send(input: {
    siteId: string;
    effectKey: string;
    to: string;
    subject: string;
    body: string;
    signal: AbortSignal;
  }): Promise<
    { state: "accepted" | "delivered"; receipt: string } | { state: "failed"; retryable: boolean }
  >;
};
const lookupSchema = z.discriminatedUnion("state", [
  z.object({ state: z.enum(["absent", "unknown"]) }),
  z.object({ state: z.enum(["accepted", "delivered"]), receipt: opaqueReferenceSchema(128) }),
]);
const sendSchema = z.discriminatedUnion("state", [
  z.object({ state: z.enum(["accepted", "delivered"]), receipt: opaqueReferenceSchema(128) }),
  z.object({ state: z.literal("failed"), retryable: z.boolean() }),
]);
const key = (id: string) => "tancrm:contact-mail:" + id;
const signal = () => AbortSignal.timeout(10_000);
async function result<T>(fn: () => Promise<unknown>, schema: z.ZodType<T>) {
  try {
    return schema.parse(await fn());
  } catch {
    return undefined;
  }
}
function eligible(doc: Mail, now: string) {
  return (
    ["pending", "processing", "retry", "uncertain"].includes(doc.state) &&
    (!doc.nextAttemptAt || Date.parse(doc.nextAttemptAt) <= Date.parse(now))
  );
}
export async function processContactMail(input: {
  siteId: string;
  transportId: string;
  provider: ContactMailProvider;
  now?: string;
  limit?: number;
  authorizeSender: (input: {
    siteId: string;
    userId: string;
    transportId: string;
    contactId: string;
    kind: "transactional" | "marketing";
    purpose: string;
    signal: AbortSignal;
  }) => Promise<boolean>;
}) {
  const site = z.string().min(1).max(255).parse(input.siteId);
  const transport = opaqueReferenceSchema(128).parse(input.transportId);
  const now = z.iso.datetime({ offset: true }).parse(input.now ?? new Date().toISOString());
  const limit = z
    .int()
    .min(1)
    .max(100)
    .parse(input.limit ?? 50);
  const ids = await transaction(async (tx) =>
    (await rows(tx, collection, site))
      .map((row) => ({ id: row.id, doc: contactMailDocument.parse(row.doc) }))
      .filter(({ doc }) => doc.transportId === transport && eligible(doc, now))
      .sort((a, b) => a.doc.createdAt.localeCompare(b.doc.createdAt) || a.id.localeCompare(b.id))
      .slice(0, limit)
      .map((row) => row.id),
  );
  for (const id of ids) {
    await transaction(async (tx) => {
      const row = await tx.getDocument(collection, id);
      if (!row) {
        return;
      }
      const doc = contactMailDocument.parse(row.doc);
      if (doc.siteId !== site || doc.transportId !== transport || !eligible(doc, now)) {
        return;
      }
      const found = await result(
        () => input.provider.lookup({ siteId: site, effectKey: key(id), signal: signal() }),
        lookupSchema,
      );
      let outcome: Partial<Mail>;
      if (found?.state === "accepted" || found?.state === "delivered") {
        outcome = { state: found.state, receipt: found.receipt };
      } else if (!found || found.state === "unknown") {
        outcome = { state: "uncertain", reason: "provider-unknown" };
      } else {
        const to = await recipient(tx, site, doc);
        const blocked = to ? await policy(tx, site, doc, now) : undefined;
        const authorized =
          to && !blocked
            ? await result(
                () =>
                  input.authorizeSender({
                    siteId: site,
                    userId: doc.createdBy,
                    transportId: transport,
                    contactId: doc.contactId,
                    kind: doc.kind,
                    purpose: doc.purpose,
                    signal: signal(),
                  }),
                z.boolean(),
              )
            : false;
        if (!to) {
          outcome = { state: "skipped", reason: "recipient-changed" };
        } else if (blocked) {
          outcome = { state: "skipped", reason: blocked };
        } else if (authorized === undefined) {
          outcome = { state: "uncertain", reason: "provider-unknown" };
        } else if (!authorized) {
          outcome = { state: "skipped", reason: "sender-unavailable" };
        } else {
          const sent = await result(
            () =>
              input.provider.send({
                siteId: site,
                effectKey: key(id),
                to,
                subject: doc.subject,
                body: doc.body,
                signal: signal(),
              }),
            sendSchema,
          );
          outcome = !sent
            ? { state: "uncertain", reason: "provider-unknown" }
            : sent.state === "failed"
              ? {
                  state: sent.retryable && doc.attempts < 4 ? "retry" : "failed",
                  reason: !sent.retryable
                    ? "provider-rejected"
                    : doc.attempts < 4
                      ? "provider-retry"
                      : "attempt-limit",
                }
              : { state: sent.state, receipt: sent.receipt };
        }
      }
      const { reason: _reason, nextAttemptAt: _next, ...rest } = doc;
      await persist(tx, id, {
        ...rest,
        ...outcome,
        attempts: doc.attempts + 1,
        updatedAt: now,
        ...(["retry", "uncertain"].includes(outcome.state ?? "")
          ? { nextAttemptAt: new Date(Date.parse(now) + 60_000).toISOString() }
          : null),
      });
    });
  }
  return { considered: ids.length };
}
export async function reconcileContactMailDelivery(input: {
  siteId: string;
  transportId: string;
  id: string;
  provider: ContactMailProvider;
}) {
  z.uuid().parse(input.id);
  return transaction(async (tx) => {
    const row = await tx.getDocument(collection, input.id);
    if (!row || row.doc.siteId !== input.siteId || row.doc.transportId !== input.transportId) {
      throw new CmsError("Contact mail not found.", "NOT_FOUND");
    }
    const doc = contactMailDocument.parse(row.doc);
    if (doc.state !== "accepted") {
      return view(row.id, doc);
    }
    const found = await result(
      () =>
        input.provider.lookup({ siteId: input.siteId, effectKey: key(row.id), signal: signal() }),
      lookupSchema,
    );
    if (found?.state !== "delivered" || found.receipt !== doc.receipt) {
      return view(row.id, doc);
    }
    const updated: Mail = { ...doc, state: "delivered", updatedAt: new Date().toISOString() };
    await persist(tx, row.id, updated);
    return view(row.id, updated);
  });
}

/** Collections needed by the proposal producer. Acquire these with its other locks in sorted order. */
export const proposalMailLocks = [
  contactCollection.name,
  contactMergeCollection.name,
  suppressionCollection.name,
  marketingConsentCollection.name,
  eventTemplateCollection.name,
  mailOpenCollection.name,
  collection,
];

export async function queueProposalMailInTransaction(
  tx: StorageOps,
  site: string,
  actor: string,
  transport: string,
  input: { id: string; number: string; contactId: string },
) {
  const transportId = opaqueReferenceSchema(128).parse(transport);
  if ((await rows(tx, collection, site, "requestKey", input.id)).length) {
    throw conflict();
  }
  const contact = await tx.getDocument(contactCollection.name, input.contactId);
  const revision = z.int().positive().safeParse(contact?.doc._revision);
  if (
    !revision.success ||
    !(await recipient(tx, site, { contactId: input.contactId, contactRevision: revision.data }))
  ) {
    throw conflict();
  }
  const now = new Date().toISOString();
  const data = {
    contactId: input.contactId,
    contactRevision: revision.data,
    requestKey: input.id,
    kind: "transactional" as const,
    purpose: "quote-sent",
  };
  if (await policy(tx, site, data, now)) {
    throw conflict();
  }
  const template = await readEventMailTemplateInTransaction(tx, site, "quote-sent");
  const rendered = renderEventMail("quote-sent", template.template, {
    "contact.name": z.string().min(1).max(255).parse(contact?.doc.name),
    "quote.number": input.number,
  });
  const doc = contactMailDocument.parse({
    ...data,
    ...rendered,
    siteId: site,
    transportId,
    templateRevision: template.revision,
    createdBy: actor,
    createdAt: now,
    updatedAt: now,
    state: "pending",
    attempts: 0,
  });
  await persist(tx, crypto.randomUUID(), doc);
}

import { assertFeatureEnabled } from "./feature-controls.ts";
import { featureControlsCollection } from "./feature-controls-model.ts";
import { createHash } from "node:crypto";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { DocumentRecord, StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactCollection } from "./definition.ts";
import { parseCsv, preflightSiteCsv, csvMapping } from "./contact-csv.ts";
import { saveContact, contactFields } from "./contacts.ts";
import { businessActivityCollection } from "./business-activity-model.ts";
import { statusSettingsCollection } from "./status-model.ts";
import { portalPolicyCollection } from "./portal-policy-model.ts";
import {
  activityCollection,
  identityLinkCollection,
  incomingCollection,
  portalGrantCollection,
} from "./incoming-model.ts";
import type { SourceContext } from "./incoming-model.ts";
import {
  acceptIncoming,
  createIdentityLink,
  resolveIncoming,
  revokeIdentityLink,
} from "./incoming.ts";
import { csvSourceInput, csvRowCollection, csvSourceCollection } from "./csv-import-model.ts";

const csvIdentity = z
  .string()
  .trim()
  .regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/);
export const csvRowInput = z
  .strictObject({
    key: csvIdentity,
    subject: csvIdentity.optional(),
    additionalSubjects: z.array(csvIdentity).max(4).default([]),
    values: z.strictObject(contactFields).partial().required({ name: true, email: true }),
  })
  .refine((row) => {
    const subjects = [row.subject ?? row.key, ...row.additionalSubjects];
    return new Set(subjects).size === subjects.length;
  }, "Source identities must be distinct.");

const index = (id: string) => ({
  published: false,
  locale: "en",
  title: id,
  slug: null,
  publishAt: null,
  unpublishAt: null,
  deletedAt: null,
});
const missing = () => new CmsError("CSV source or row not found.", "NOT_FOUND");
const conflict = () => new CmsError("CSV identity requires review.", "CONFLICT");
const denied = () => new CmsError("CSV source is disabled.", "FORBIDDEN");
async function transaction<T>(site: string, fn: (tx: StorageOps) => Promise<T>) {
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "CSV import requires atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("CSV import locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [
      contactCollection.name,
      statusSettingsCollection.name,
      businessActivityCollection.name,
      portalGrantCollection.name,
      portalPolicyCollection.name,
      identityLinkCollection.name,
      incomingCollection.name,
      activityCollection.name,
      csvSourceCollection.name,
      csvRowCollection.name,
      featureControlsCollection.name,
    ].sort()) {
      await tx.lockCollection(name);
    }
    await assertFeatureEnabled(site, "csvimporterlite", tx);
    return fn(tx);
  });
}
async function put(tx: StorageOps, collection: string, id: string, doc: DocumentRecord["doc"]) {
  await tx.putDocument({ collection, id, doc, updatedAt: new Date().toISOString() }, index(id));
}
async function sourceRecord(tx: StorageOps, site: string, id: string, active = true) {
  const row = await tx.getDocument(csvSourceCollection.name, id);
  if (!row || row.deletedAt || row.doc.siteId !== site) {
    throw missing();
  }
  if (active && row.doc.state !== "active") {
    throw denied();
  }
  return row;
}
export const csvImportDataCollections = [
  contactCollection.name,
  statusSettingsCollection.name,
  businessActivityCollection.name,
  portalGrantCollection.name,
  portalPolicyCollection.name,
  identityLinkCollection.name,
  incomingCollection.name,
  activityCollection.name,
  csvSourceCollection.name,
  csvRowCollection.name,
];
const scope = (site: string, id: string): SourceContext => ({
  siteId: site,
  sourceId: "csv-import",
  instanceId: id,
  state: "active",
});
async function rows(tx: StorageOps, collection: string, where: Array<[string, string]>) {
  const result: Awaited<ReturnType<StorageOps["queryDocuments"]>>["items"] = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: where.map(([field, value]) => ({ field, value, scalar: true })),
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    result.push(...page.items);
    if (result.length > 10000) {
      throw new CmsError("CSV source exceeds the supported limit.", "CONFLICT");
    }
    if (page.items.length < 1000) {
      return result;
    }
  }
}
export async function createCsvSource(
  site: string,
  actor: string,
  input: z.input<typeof csvSourceInput>,
) {
  const data = csvSourceInput.parse(input);
  return transaction(site, async (tx) => {
    const id = crypto.randomUUID(),
      createdAt = new Date().toISOString();
    await put(tx, csvSourceCollection.name, id, {
      siteId: site,
      name: data.name,
      evidence: data.evidence,
      state: "active",
      createdAt,
      createdBy: actor,
    });
    return { id, name: data.name, state: "active" as const };
  });
}
export async function listCsvSources(site: string) {
  return transaction(site, async (tx) =>
    (await rows(tx, csvSourceCollection.name, [["siteId", site]])).map((r) => ({
      id: r.id,
      name: z.string().parse(r.doc.name),
      state: z.enum(["active", "revoked"]).parse(r.doc.state),
    })),
  );
}
function receipt(row: { id: string; doc: Record<string, unknown> }, replayed: boolean) {
  return { id: row.id, state: z.enum(["linked", "pending"]).parse(row.doc.state), replayed };
}
export async function importCsvRow(
  site: string,
  actor: string,
  sourceId: string,
  input: z.input<typeof csvRowInput>,
) {
  z.uuid().parse(sourceId);
  const { key, values, subject = key, additionalSubjects } = csvRowInput.parse(input);
  const entries = Object.entries(values).sort(([a], [b]) => a.localeCompare(b));
  // Preserve existing receipt digests for the original key-as-subject format.
  const digest = createHash("sha256")
    .update(
      JSON.stringify(
        subject === key && !additionalSubjects.length
          ? entries
          : [entries, subject, [...additionalSubjects].sort()],
      ),
    )
    .digest("hex");
  return transaction(site, async (tx) => {
    await sourceRecord(tx, site, sourceId);
    const prior = await rows(tx, csvRowCollection.name, [
      ["siteId", site],
      ["sourceId", sourceId],
      ["key", key],
    ]);
    const same = prior.find((r) => r.doc.digest === digest);
    if (same) {
      return receipt(same, true);
    }
    const capacity = await tx.queryDocuments({
      collections: [csvRowCollection.name],
      where: [
        { field: "siteId", value: site, scalar: true },
        { field: "sourceId", value: sourceId, scalar: true },
      ],
      offset: 9999,
      limit: 1,
    });
    if (capacity.items.length) {
      throw new CmsError("CSV source exceeds 10000 receipts.", "CONFLICT");
    }
    const links = await rows(tx, identityLinkCollection.name, [
      ["siteId", site],
      ["sourceId", "csv-import"],
      ["instanceId", sourceId],
      ["subject", subject],
    ]);
    const active = links.filter((r) => r.doc.state === "active");
    const ambiguous = links.length > 0 && (active.length !== 1 || links.length !== 1);
    if (!prior.length && !links.length && !additionalSubjects.length && values.email) {
      const match = await tx.queryDocuments({
        collections: [contactCollection.name],
        includeDeleted: true,
        where: [
          {
            or: [
              { field: "email", value: values.email, scalar: true },
              { field: "aliases", value: values.email },
            ],
          },
        ],
        limit: 1,
      });
      if (!match.items.length) {
        const contact = await saveContact(
          values,
          actor,
          undefined,
          site,
          undefined,
          undefined,
          false,
          tx,
        );
        await createIdentityLink(
          scope(site, sourceId),
          {
            subject,
            proofType: "staff-attested-csv",
            verifierId: actor,
            verifiedAt: new Date().toISOString(),
          },
          contact.id,
          actor,
          async () => true,
          tx,
        );
        return recordRow(
          tx,
          site,
          actor,
          sourceId,
          key,
          digest,
          values.email,
          false,
          contact.id,
          true,
          subject,
          additionalSubjects,
        );
      }
    }
    return recordRow(
      tx,
      site,
      actor,
      sourceId,
      key,
      digest,
      values.email,
      Boolean(prior.length || ambiguous),
      undefined,
      false,
      subject,
      additionalSubjects,
    );
  });
}
async function recordRow(
  tx: StorageOps,
  site: string,
  _actor: string,
  sourceId: string,
  key: string,
  digest: string,
  email: string,
  quarantine: boolean,
  createdId?: string,
  created = false,
  subject = key,
  additionalSubjects: Array<string> = [],
) {
  const itemKey = createHash("sha256")
    .update(key + ":" + digest)
    .digest("hex");
  const source = scope(site, sourceId);
  const result = await acceptIncoming(
    source,
    {
      siteId: site,
      itemKey,
      subject,
      additionalSubjects,
      ...(email ? { email } : {}),
      activityKind: "import-row",
      summary: "CSV contact import",
    },
    async () => true,
    { transaction: tx, unverified: quarantine },
  );
  const incoming = await rows(tx, incomingCollection.name, [
    ["siteId", site],
    ["sourceId", "csv-import"],
    ["instanceId", sourceId],
    ["itemKey", itemKey],
  ]);
  if (incoming.length !== 1) {
    throw conflict();
  }
  const id = crypto.randomUUID();
  const state = result.disposition === "linked" ? "linked" : "pending";
  let contactId = createdId;
  if (state === "linked" && !contactId) {
    const activity = await tx.getDocument(
      activityCollection.name,
      z.uuid().parse(incoming[0]!.doc.activityId),
    );
    if (!activity || activity.doc.siteId !== site) {
      throw conflict();
    }
    contactId = z.uuid().parse(activity.doc.contactId);
  }
  const doc = {
    siteId: site,
    sourceId,
    key,
    subject,
    digest,
    incomingId: incoming[0]!.id,
    state,
    ...(contactId ? { contactId } : {}),
    createdContact: created,
  };
  await put(tx, csvRowCollection.name, id, doc);
  return receipt({ id, doc }, false);
}
export async function resolveCsvRow(
  site: string,
  actor: string,
  sourceId: string,
  rowId: string,
  contactId: string,
) {
  z.uuid().parse(sourceId);
  z.uuid().parse(rowId);
  z.uuid().parse(contactId);
  return transaction(site, async (tx) => {
    await sourceRecord(tx, site, sourceId);
    const row = await tx.getDocument(csvRowCollection.name, rowId);
    if (!row || row.doc.siteId !== site || row.doc.sourceId !== sourceId) {
      throw missing();
    }
    if (row.doc.state === "linked") {
      if (row.doc.contactId !== contactId) {
        throw conflict();
      }
      return receipt(row, true);
    }
    const contact = await tx.getDocument(contactCollection.name, contactId);
    if (!contact || contact.deletedAt || contact.doc.deletedAt || contact.doc.siteId !== site) {
      throw missing();
    }
    const subject = z.string().parse(row.doc.subject ?? row.doc.key);
    const incoming = await tx.getDocument(
      incomingCollection.name,
      z.uuid().parse(row.doc.incomingId),
    );
    if (
      !incoming ||
      incoming.doc.siteId !== site ||
      incoming.doc.sourceId !== "csv-import" ||
      incoming.doc.instanceId !== sourceId ||
      incoming.doc.subject !== subject
    ) {
      throw missing();
    }
    const additionalSubjects = z.array(csvIdentity).parse(incoming.doc.additionalSubjects ?? []);
    for (const identity of [subject, ...additionalSubjects]) {
      const links = await rows(tx, identityLinkCollection.name, [
        ["siteId", site],
        ["sourceId", "csv-import"],
        ["instanceId", sourceId],
        ["subject", identity],
      ]);
      if (
        links.length > 1 ||
        links.some((l) => l.doc.state !== "active" || l.doc.contactId !== contactId)
      ) {
        throw conflict();
      }
    }
    await createIdentityLink(
      scope(site, sourceId),
      {
        subject,
        proofType: "staff-attested-csv",
        verifierId: actor,
        verifiedAt: new Date().toISOString(),
      },
      contactId,
      actor,
      async () => true,
      tx,
    );
    await resolveIncoming(
      site,
      actor,
      { id: z.uuid().parse(row.doc.incomingId), action: "link", contactId },
      async () => true,
      tx,
    );
    const doc = { ...row.doc, state: "linked", contactId };
    await put(tx, csvRowCollection.name, rowId, doc);
    return receipt({ id: rowId, doc }, false);
  });
}
export async function rollbackCsvSource(site: string, actor: string, sourceId: string) {
  z.uuid().parse(sourceId);
  return transaction(site, async (tx) => {
    const source = await sourceRecord(tx, site, sourceId, false);
    if (source.doc.state === "revoked") {
      return {
        revokedLinks: Number(source.doc.revokedLinks),
        retainedCreatedContacts: Number(source.doc.retainedCreatedContacts),
        replayed: true,
      };
    }
    const links = await rows(tx, identityLinkCollection.name, [
      ["siteId", site],
      ["sourceId", "csv-import"],
      ["instanceId", sourceId],
      ["state", "active"],
    ]);
    const receipts = await rows(tx, csvRowCollection.name, [
      ["siteId", site],
      ["sourceId", sourceId],
    ]);
    const retainedCreatedContacts = new Set(
      receipts.filter((r) => r.doc.createdContact === true).map((r) => r.doc.contactId),
    ).size;
    for (const link of links) {
      await revokeIdentityLink(site, link.id, actor, tx);
    }
    const doc = {
      ...source.doc,
      state: "revoked",
      revokedAt: new Date().toISOString(),
      revokedBy: actor,
      revokedLinks: links.length,
      retainedCreatedContacts,
    };
    await put(tx, csvSourceCollection.name, sourceId, doc);
    return { revokedLinks: links.length, retainedCreatedContacts, replayed: false };
  });
}

export const csvBatchInput = z.strictObject({
  sourceId: z.uuid(),
  csv: z.string(),
  mapping: csvMapping,
  keyHeader: z.string().min(1).max(160),
  subjectHeader: z.string().min(1).max(160).optional(),
  additionalSubjectHeaders: z.array(z.string().min(1).max(160)).max(4).default([]),
  offset: z.int().min(0).max(5000).default(0),
});
export async function importCsvBatch(
  site: string,
  actor: string,
  input: z.input<typeof csvBatchInput>,
) {
  const { sourceId, csv, mapping, keyHeader, subjectHeader, additionalSubjectHeaders, offset } =
    csvBatchInput.parse(input);
  const identityHeaders = [
    keyHeader,
    ...(subjectHeader ? [subjectHeader] : []),
    ...additionalSubjectHeaders,
  ];
  if (
    !mapping.email ||
    new Set(identityHeaders).size !== identityHeaders.length ||
    identityHeaders.some((header) => Object.values(mapping).includes(header))
  ) {
    throw new CmsError("Map a separate source key and email.", "BAD_REQUEST");
  }
  const checked = await preflightSiteCsv(site, { csv, mapping });
  const [headers, ...cells] = parseCsv(csv);
  const indexes = identityHeaders.map((header) => headers?.indexOf(header) ?? -1);
  if (indexes.some((index) => index < 0)) {
    throw new CmsError("Source identity header not found.", "BAD_REQUEST");
  }
  const keyIndex = indexes[0]!;
  const subjectIndex = subjectHeader ? headers!.indexOf(subjectHeader) : keyIndex;
  const additionalIndexes = additionalSubjectHeaders.map((header) => headers!.indexOf(header));
  const keys = cells.map((row) => (row[keyIndex] ?? "").trim());
  const counts = new Map<string, number>();
  for (const key of keys) {
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  const result: Array<{
    row: number;
    state: "linked" | "pending" | "invalid";
    id?: string;
    replayed?: boolean;
  }> = [];
  for (let i = offset; i < Math.min(offset + 25, checked.rows.length); i++) {
    const row = checked.rows[i]!,
      key = keys[i] ?? "";
    const subject = (cells[i]?.[subjectIndex] ?? "").trim();
    const additionalSubjects = additionalIndexes
      .map((index) => (cells[i]?.[index] ?? "").trim())
      .filter(Boolean);
    if (
      row.errors.length ||
      counts.get(key) !== 1 ||
      !csvIdentity.safeParse(key).success ||
      !csvIdentity.safeParse(subject).success ||
      additionalSubjects.some((value) => !csvIdentity.safeParse(value).success) ||
      new Set([subject, ...additionalSubjects]).size !== additionalSubjects.length + 1 ||
      !row.values.name ||
      !row.values.email
    ) {
      result.push({ row: row.row, state: "invalid" });
      continue;
    }
    const imported = await importCsvRow(site, actor, sourceId, {
      key,
      subject,
      additionalSubjects,
      values: { ...row.values, name: row.values.name, email: row.values.email },
    });
    result.push({ row: row.row, ...imported });
  }
  const next = offset + result.length;
  return { items: result, nextOffset: next < checked.rows.length ? next : null };
}
export async function listCsvRows(site: string, sourceId: string) {
  z.uuid().parse(sourceId);
  return transaction(site, async (tx) => {
    await sourceRecord(tx, site, sourceId, false);
    return (
      await rows(tx, csvRowCollection.name, [
        ["siteId", site],
        ["sourceId", sourceId],
      ])
    )
      .filter((r) => r.doc.state === "pending")
      .map((r) => ({ id: r.id, key: z.string().parse(r.doc.key) }));
  });
}

import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import type { z } from "zod";
import {
  defaultEventMailTemplate,
  eventMailFields,
  mailEventSchema,
  renderEventMail,
  validateEventMailTemplate,
} from "./event-mail-renderer.ts";
import type { MailEvent } from "./event-mail-renderer.ts";
import {
  eventTemplateCollection,
  eventTemplateDocument,
  eventTemplatePreviewInput,
  eventTemplateSaveInput,
} from "./event-mail-template-model.ts";

const collection = eventTemplateCollection.name;
const conflict = () =>
  new CmsError("Mail template changed or its history needs review.", "CONFLICT");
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
      "Mail templates require writable atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx) => {
    if (!tx.lockCollection) {
      throw new CmsError("Mail template locking is unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    await tx.lockCollection(collection);
    return fn(tx);
  });
}
/** The caller holds the template collection lock. */
export async function readEventMailTemplateInTransaction(
  tx: StorageOps,
  siteId: string,
  event: MailEvent,
) {
  const records: Array<z.output<typeof eventTemplateDocument>> = [];
  for (let offset = 0; ; offset += 1000) {
    const page = await tx.queryDocuments({
      collections: [collection],
      where: [
        { field: "siteId", value: siteId, scalar: true },
        { field: "event", value: event, scalar: true },
      ],
      sort: { field: "id", dir: "asc" },
      offset,
      limit: 1000,
    });
    records.push(...page.items.map((row) => eventTemplateDocument.parse(row.doc)));
    if (page.items.length < 1000) {
      break;
    }
  }
  records.sort((a, b) => a.revision - b.revision);
  if (records.some((record, index) => record.revision !== index + 1)) {
    throw conflict();
  }
  const latest = records.at(-1);
  return {
    event,
    fields: eventMailFields(event),
    revision: latest?.revision ?? 0,
    template: latest?.template ?? defaultEventMailTemplate(event),
  };
}
export async function listEventMailTemplates(siteId: string) {
  return transaction(async (tx) => {
    const items = [];
    for (const event of mailEventSchema.options) {
      items.push(await readEventMailTemplateInTransaction(tx, siteId, event));
    }
    return { items };
  });
}
export function previewEventMailTemplate(input: z.input<typeof eventTemplatePreviewInput>) {
  const { event, template } = eventTemplatePreviewInput.parse(input);
  const samples: Record<string, string> = {
    "contact.name": "Example contact",
    "message.content": "Example message",
    "task.title": "Example task",
    "task.startsAt": "2026-01-01T09:00:00Z",
    "quote.number": "Q-001",
    "invoice.number": "INV-001",
    "statement.reference": "ST-001",
    "portal.link": "https://example.test/portal",
  };
  try {
    return renderEventMail(
      event,
      template,
      Object.fromEntries(eventMailFields(event).map((key) => [key, samples[key]])),
    );
  } catch {
    throw new CmsError("Mail template contains invalid placeholders or content.", "BAD_REQUEST");
  }
}
export async function saveEventMailTemplate(
  siteId: string,
  actor: string,
  input: z.input<typeof eventTemplateSaveInput>,
) {
  const data = eventTemplateSaveInput.parse(input);
  try {
    validateEventMailTemplate(data.event, data.template);
  } catch {
    throw new CmsError("Mail template contains invalid placeholders or content.", "BAD_REQUEST");
  }
  return transaction(async (tx) => {
    const current = await readEventMailTemplateInTransaction(tx, siteId, data.event);
    if (
      current.revision === data.revision + 1 &&
      JSON.stringify(current.template) === JSON.stringify(data.template)
    ) {
      const previous = await tx.queryDocuments({
        collections: [collection],
        where: [
          { field: "siteId", value: siteId, scalar: true },
          { field: "event", value: data.event, scalar: true },
          { field: "revision", value: current.revision, scalar: true },
        ],
        limit: 2,
      });
      if (
        previous.items.length === 1 &&
        eventTemplateDocument.parse(previous.items[0].doc).actor === actor
      ) {
        return current;
      }
    }
    if (current.revision !== data.revision) {
      throw conflict();
    }
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    const doc = eventTemplateDocument.parse({
      siteId,
      actor,
      event: data.event,
      revision: current.revision + 1,
      template: data.template,
      recordedAt: now,
    });
    await tx.putDocument({ collection, id, doc, updatedAt: now }, index(id));
    return {
      event: data.event,
      fields: eventMailFields(data.event),
      revision: doc.revision,
      template: doc.template,
    };
  });
}

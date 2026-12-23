import { assertFeatureEnabled } from "./feature-controls.ts";
import { CmsError } from "@tanstack/cms-core";
import { getStorage } from "@tanstack/cms-core/server";
import type { StorageOps } from "@tanstack/cms-core/storage";
import { z } from "zod";
import { contactFields } from "./contacts.ts";
import { contactCollection } from "./definition.ts";
import { previewSegment, segmentDataCollections } from "./contact-segments.ts";
import { segmentDefinition, segmentCollection } from "./contact-segment-model.ts";
import { getStatusSettings } from "./status-settings.ts";

export const csvFields = [
  "name",
  "email",
  "status",
  "address1",
  "address2",
  "city",
  "county",
  "postcode",
  "country",
  "secondaryAddress1",
  "secondaryAddress2",
  "secondaryCity",
  "secondaryCounty",
  "secondaryPostcode",
  "secondaryCountry",
] as const;
export const csvField = z.enum(csvFields);
export type CsvField = z.infer<typeof csvField>;
export const csvMapping = z.partialRecord(csvField, z.string().min(1).max(160));
export const preflightInput = z.strictObject({ csv: z.string(), mapping: csvMapping });
export const exportInput = z
  .strictObject({
    fields: z
      .array(csvField)
      .min(1)
      .max(csvFields.length)
      .refine((a) => new Set(a).size === a.length),
    segment: segmentDefinition.optional(),
    segmentId: z.uuid().optional(),
  })
  .refine((v) => !(v.segment && v.segmentId), "Choose one segment.");
const invalid = () => new CmsError("Invalid or unsupported CSV.", "BAD_REQUEST");

export function parseCsv(input: string): Array<Array<string>> {
  if (new TextEncoder().encode(input).length > 1_000_000) {
    throw invalid();
  }
  const text = input.replace(/^\uFEFF/, "");
  const rows: Array<Array<string>> = [];
  let row: Array<string> = [],
    field = "",
    state: "start" | "plain" | "quoted" | "closed" = "start";
  const cell = () => {
    row.push(field);
    field = "";
    state = "start";
    if (row.length > 32) {
      throw invalid();
    }
  };
  const line = () => {
    cell();
    rows.push(row);
    row = [];
    if (rows.length > 5001) {
      throw invalid();
    }
  };
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (state === "quoted") {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          state = "closed";
        }
      } else {
        field += ch;
      }
    } else if (ch === ",") {
      cell();
    } else if (ch === "\r" || ch === "\n") {
      line();
      if (ch === "\r" && text[i + 1] === "\n") {
        i++;
      }
    } else if (ch === '"' && state === "start") {
      state = "quoted";
    } else {
      if (state === "closed" || ch === '"') {
        throw invalid();
      }
      field += ch;
      state = "plain";
    }
  }
  if (state === "quoted") {
    throw invalid();
  }
  if (row.length || field.length || state !== "start") {
    line();
  }
  return rows;
}
export function preflightCsv(
  csv: string,
  mapping: z.input<typeof csvMapping>,
  statuses: ReadonlyArray<string>,
) {
  const map = csvMapping.parse(mapping);
  const [headers, ...rows] = parseCsv(csv);
  if (
    !headers?.length ||
    headers.some((h) => !h.trim()) ||
    new Set(headers).size !== headers.length
  ) {
    throw invalid();
  }
  const entries = Object.entries(map) as Array<[CsvField, string]>;
  if (
    !map.name ||
    new Set(entries.map(([, h]) => h)).size !== entries.length ||
    entries.some(([, h]) => !headers.includes(h))
  ) {
    throw invalid();
  }
  return {
    headers,
    rows: rows.map((cells, index) => {
      const values: Partial<Record<CsvField, string>> = {};
      const errors: Array<string> = [];
      if (cells.length !== headers.length) {
        errors.push("Column count differs from the header.");
      }
      for (const [field, header] of entries) {
        const parsed = contactFields[field].safeParse(cells[headers.indexOf(header)] ?? "");
        if (!parsed.success) {
          errors.push("Invalid " + field + ".");
        } else if (parsed.data !== undefined) {
          values[field] = parsed.data;
        }
      }
      if (values.status && !statuses.includes(values.status)) {
        errors.push("Unknown status.");
      }
      return { row: index + 2, values, errors };
    }),
  };
}

export function encodeCsv(
  headers: ReadonlyArray<string>,
  rows: ReadonlyArray<ReadonlyArray<string>>,
) {
  const escape = (raw: string) => {
    const normalized = raw.normalize("NFKC");
    const value =
      /^[\t\r\n]/u.test(normalized) || /^\s*[=+\-@]/u.test(normalized) ? "'" + raw : raw;
    return /[",\r\n]/u.test(value) ? '"' + value.replaceAll('"', '""') + '"' : value;
  };
  return [headers, ...rows].map((row) => row.map(escape).join(",")).join("\r\n") + "\r\n";
}
export async function preflightSiteCsv(site: string, input: z.input<typeof preflightInput>) {
  await assertFeatureEnabled(site, "csvimporterlite");
  const settings = await getStatusSettings(site);
  return preflightCsv(
    input.csv,
    input.mapping,
    settings.statuses.filter((s) => s.active).map((s) => s.key),
  );
}
export async function exportContactCsv(site: string, input: z.input<typeof exportInput>) {
  const parsed = exportInput.parse(input);
  const { fields } = parsed;
  const storage = await getStorage();
  if (storage.name !== "postgres" || storage.transactionMode !== "atomic" || storage.readOnly) {
    throw new CmsError(
      "CSV export requires atomic Postgres storage.",
      "STORAGE_CAPABILITY_MISSING",
    );
  }
  return storage.transaction(async (tx: StorageOps) => {
    if (!tx.lockCollection) {
      throw new CmsError("CSV export locking unavailable.", "STORAGE_CAPABILITY_MISSING");
    }
    for (const name of [...new Set(segmentDataCollections)].sort()) {
      await tx.lockCollection(name);
    }
    let segment = parsed.segment;
    if (parsed.segmentId) {
      const row = await tx.getDocument(segmentCollection.name, parsed.segmentId);
      if (!row || row.deletedAt || row.doc.siteId !== site) {
        throw new CmsError("Segment not found.", "NOT_FOUND");
      }
      segment = segmentDefinition.parse(row.doc.definition);
    }
    const records: Array<Array<string>> = [];
    for (let offset = 0; ; offset += 100) {
      const ids = segment
        ? (await previewSegment(site, segment, { offset, limit: 100 }, tx)).items.map((r) => r.id)
        : (
            await tx.queryDocuments({
              collections: [contactCollection.name],
              where: [{ field: "siteId", value: site, scalar: true }],
              sort: { field: "id", dir: "asc" },
              offset,
              limit: 100,
            })
          ).items.map((r) => r.id);
      for (const id of ids) {
        const row = await tx.getDocument(contactCollection.name, id);
        if (!row || row.deletedAt || row.doc.deletedAt || row.doc.siteId !== site) {
          continue;
        }
        records.push(
          fields.map((field) =>
            typeof row.doc[field] === "string" ? (row.doc[field] as string) : "",
          ),
        );
        if (records.length > 5000) {
          throw new CmsError("CSV export exceeds 5000 contacts.", "CONFLICT");
        }
      }
      if (ids.length < 100) {
        break;
      }
    }
    return { csv: encodeCsv(fields, records), count: records.length };
  });
}

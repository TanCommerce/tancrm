import { expect, it } from "vite-plus/test";
import { preflightCsv, encodeCsv } from "../src/contact-csv.ts";

it("maps quoted multiline rows and reports invalid rows without partial identities", () => {
  const result = preflightCsv(
    '\uFEFFFull name,Email\r\n"Jane, Doe",JANE@example.test\r\n"Two\nLines",bad\r\n',
    { name: "Full name", email: "Email" },
    ["lead"],
  );
  expect(result.rows[0]).toMatchObject({
    row: 2,
    values: { name: "Jane, Doe", email: "jane@example.test" },
    errors: [],
  });
  expect(result.rows[1]?.errors.length).toBeGreaterThan(0);
  expect(() => preflightCsv("Name,Name\nA,B", { name: "Name" }, ["lead"])).toThrow();
  expect(() => preflightCsv('Name\n"unfinished', { name: "Name" }, ["lead"])).toThrow();
});
it("escapes CSV and neutralizes spreadsheet formulas in all selected cells", () => {
  expect(
    encodeCsv(
      ["Name", "Email"],
      [
        ["=1+1", 'a,"b"'],
        ["  ＋SUM(A1)", "\ttext"],
      ],
    ),
  ).toBe('Name,Email\r\n\'=1+1,"a,""b"""\r\n\'  ＋SUM(A1),\'\ttext\r\n');
});

import { afterAll, beforeAll } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { exportContactCsv, preflightSiteCsv } from "../src/contact-csv.ts";
import { saveSegment } from "../src/contact-segments.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
it("exports selected site fields and saved segment members without protected values", async () => {
  await saveContact(
    { name: "=formula", email: "csv@example.test", status: "lead" },
    "staff",
    undefined,
    "csv-a",
  );
  await saveContact(
    { name: "Other", email: "other@example.test", status: "lead" },
    "staff",
    undefined,
    "csv-b",
  );
  const segment = await saveSegment("csv-a", "staff", {
    name: "Leads",
    revision: 0,
    mode: "all",
    conditions: [{ field: "status", operator: "equal", value: "lead" }],
  });
  const result = await exportContactCsv("csv-a", {
    fields: ["name", "email"],
    segmentId: segment.id,
  });
  expect(result).toEqual({ count: 1, csv: "name,email\r\n'=formula,csv@example.test\r\n" });
  await expect(
    exportContactCsv("csv-b", { fields: ["name"], segmentId: segment.id }),
  ).rejects.toThrow();
  await expect(exportContactCsv("csv-a", { fields: ["ownerId" as never] })).rejects.toThrow();
  const preflight = await preflightSiteCsv("csv-a", {
    csv: "Name,Status\nA,unknown",
    mapping: { name: "Name", status: "Status" },
  });
  expect(preflight.rows[0]?.errors).toContain("Unknown status.");
});

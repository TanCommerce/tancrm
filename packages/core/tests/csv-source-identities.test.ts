import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { getStorage } from "@tanstack/cms-core/server";
import { contactCollection } from "../src/definition.ts";
import { associateCompany, saveCompany } from "../src/companies.ts";
import { companyAssociationCollection } from "../src/company-model.ts";
import { createCsvSource, importCsvBatch, importCsvRow, resolveCsvRow } from "../src/csv-import.ts";
import { incomingCollection } from "../src/incoming-model.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});

it("keeps row replay keys separate from conflicting source identities", async () => {
  const site = "csv-identities";
  const source = await createCsvSource(site, "staff", {
    name: "Migration",
    evidence: "migration-proof",
    attest: true,
  });
  const rows = ["A", "B", "C", "D"].map((key) => ({
    key: "row-" + key,
    subject: "person-" + key,
    values: { name: key, email: "migration-" + key.toLowerCase() + "@example.test" },
  }));
  const north = await saveCompany(site, "staff", { name: "North" });
  const south = await saveCompany(site, "staff", { name: "South" });
  async function importAndAssociate(row: (typeof rows)[number], companyId?: string) {
    expect(await importCsvRow(site, "staff", source.id, row)).toMatchObject({ state: "linked" });
    if (!companyId) {
      return;
    }
    const storage = await getStorage();
    const contacts = await storage.queryDocuments({
      collections: [contactCollection.name],
      where: [{ field: "email", value: row.values.email, scalar: true }],
      limit: 1,
    });
    await associateCompany(site, "staff", { contactId: contacts.items[0]!.id, companyId });
  }
  await importAndAssociate(rows[0]!, north.id);
  await importAndAssociate(rows[1]!, north.id);
  await fixture.restart();
  await importAndAssociate(rows[2]!, south.id);
  await importAndAssociate(rows[3]!);
  for (const row of rows) {
    expect(await importCsvRow(site, "staff", source.id, row)).toMatchObject({
      state: "linked",
      replayed: true,
    });
  }
  for (const row of rows) {
    expect(await importCsvRow(site, "staff", source.id, row)).toMatchObject({
      state: "linked",
      replayed: true,
    });
  }
  const conflict = {
    key: "row-E",
    subject: "person-B",
    additionalSubjects: ["person-A"],
    values: { name: "E", email: "migration-b@example.test" },
  };
  const pending = await importCsvRow(site, "staff", source.id, conflict);
  expect(pending).toMatchObject({ state: "pending" });
  expect(await importCsvRow(site, "staff", source.id, conflict)).toMatchObject({
    id: pending.id,
    state: "pending",
    replayed: true,
  });
  const storage = await getStorage();
  const contacts = await storage.queryDocuments({
    collections: [contactCollection.name],
    where: [{ field: "siteId", value: site, scalar: true }],
    limit: 100,
  });
  expect(contacts.items).toHaveLength(4);
  const associations = await storage.queryDocuments({
    collections: [companyAssociationCollection.name],
    where: [{ field: "siteId", value: site, scalar: true }],
    limit: 100,
  });
  expect(associations.items).toHaveLength(3);
  const a = contacts.items.find((r) => r.doc.email === "migration-a@example.test")!;
  const b = contacts.items.find((r) => r.doc.email === "migration-b@example.test")!;
  const aliasRow = await importCsvRow(site, "staff", source.id, {
    key: "another-row",
    subject: "person-A",
    values: { name: "Unchanged", email: "migration-a@example.test" },
  });
  expect(aliasRow.state).toBe("linked");
  expect(await resolveCsvRow(site, "staff", source.id, aliasRow.id, a.id)).toMatchObject({
    state: "linked",
    replayed: true,
  });
  await expect(resolveCsvRow(site, "staff", source.id, aliasRow.id, b.id)).rejects.toThrow();
  await expect(resolveCsvRow(site, "staff", source.id, pending.id, a.id)).rejects.toThrow();
  await expect(resolveCsvRow(site, "staff", source.id, pending.id, b.id)).rejects.toThrow();
  const incoming = await storage.queryDocuments({
    collections: [incomingCollection.name],
    where: [{ field: "siteId", value: site, scalar: true }],
    limit: 100,
  });
  expect(incoming.items.filter((r) => r.doc.disposition === "pending")).toHaveLength(1);
});

it("maps separate identity columns in a batch and rejects missing headers", async () => {
  const site = "csv-identity-batch";
  const source = await createCsvSource(site, "staff", {
    name: "Migration",
    evidence: "batch-proof",
    attest: true,
  });
  const input = {
    sourceId: source.id,
    keyHeader: "row",
    subjectHeader: "person",
    additionalSubjectHeaders: ["other"],
    mapping: { name: "name", email: "email" },
    csv: "row,person,other,name,email\n1,A,,Alice,alice@example.test\n2,B,,Bob,bob@example.test\n3,B,A,Conflict,bob@example.test",
  };
  const result = await importCsvBatch(site, "staff", input);
  expect(result.items.map((item) => item.state)).toEqual(["linked", "linked", "pending"]);
  expect((await importCsvBatch(site, "staff", input)).items.every((item) => item.replayed)).toBe(
    true,
  );
  await expect(
    importCsvBatch(site, "staff", { ...input, subjectHeader: "missing" }),
  ).rejects.toThrow();
});

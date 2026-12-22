import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import {
  createCsvSource,
  importCsvRow,
  rollbackCsvSource,
  resolveCsvRow,
} from "../src/csv-import.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
it("resumes rows without duplicates and isolates conflicts and rollback", async () => {
  const source = await createCsvSource("migration-a", "staff", {
    name: "Legacy",
    evidence: "audit-123",
    attest: true,
  });
  const other = await saveContact(
    { name: "Curated", email: "existing@example.test" },
    "staff",
    undefined,
    "migration-a",
  );
  const first = { key: "person-1", values: { name: "Imported", email: "new@example.test" } };
  const created = await importCsvRow("migration-a", "staff", source.id, first);
  expect(created.state).toBe("linked");
  expect(await importCsvRow("migration-a", "staff", source.id, first)).toMatchObject({
    id: created.id,
    replayed: true,
  });
  const pending = await importCsvRow("migration-a", "staff", source.id, {
    key: "person-2",
    values: { name: "Different", email: "existing@example.test" },
  });
  expect(pending.state).toBe("pending");
  await expect(
    resolveCsvRow("migration-b", "staff", source.id, pending.id, other.id),
  ).rejects.toThrow();
  expect(
    await resolveCsvRow("migration-a", "staff", source.id, pending.id, other.id),
  ).toMatchObject({ state: "linked" });
  const rollback = await rollbackCsvSource("migration-a", "staff", source.id);
  expect(rollback.revokedLinks).toBe(2);
  expect(rollback.retainedCreatedContacts).toBe(1);
  await expect(importCsvRow("migration-a", "staff", source.id, first)).rejects.toThrow();
  expect(await rollbackCsvSource("migration-a", "staff", source.id)).toMatchObject({
    replayed: true,
  });
});

import { importCsvBatch } from "../src/csv-import.ts";
it("resumes bounded batches and skips duplicate or invalid source keys", async () => {
  const source = await createCsvSource("migration-batch", "staff", {
    name: "Batch",
    evidence: "audit-456",
    attest: true,
  });
  const input = {
    sourceId: source.id,
    keyHeader: "id",
    mapping: { name: "name", email: "email" },
    csv: "id,name,email\n1,First,first@example.test\n2,Second,second@example.test\n2,Duplicate,dupe@example.test\n3,Bad,invalid",
  };
  const first = await importCsvBatch("migration-batch", "staff", input);
  expect(first.items.map((r) => r.state)).toEqual(["linked", "invalid", "invalid", "invalid"]);
  expect((await importCsvBatch("migration-batch", "staff", input)).items[0]).toMatchObject({
    replayed: true,
  });
});

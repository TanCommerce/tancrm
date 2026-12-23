import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { closeStore, getStorage } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { saveContact } from "../src/contacts.ts";
import { tancrmDefinition } from "../src/definition.ts";
import { exportPublicCmsContent } from "../src/public-transfer.ts";
import {
  applyInstallationMigration,
  previewInstallationMigration,
  restoreInstallationMigration,
} from "../src/installation-migrations.ts";

let dir: string;
function configure() {
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
  });
}
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tancrm-migration-"));
  configure();
});
afterEach(async () => {
  await closeStore();
  if (dir) {
    await rm(dir, { recursive: true, force: true });
  }
});
it("requires complete explicit ownership and restores a versioned upgrade safely", async () => {
  const legacy = await saveContact(
    { name: "Legacy", email: "legacy@example.test", status: "lead" },
    "fixture",
  );
  const bound = await saveContact(
    { name: "Bound", email: "bound@example.test", status: "customer" },
    "fixture",
    undefined,
    "site-b",
  );
  await expect(previewInstallationMigration([])).rejects.toThrow();
  const bindings = [{ id: legacy.id, siteId: "site-a", revision: legacy.revision }];
  const preview = await previewInstallationMigration(bindings);
  expect(preview).toMatchObject({ version: 0, count: 1 });
  const input = { bindings, fingerprint: preview.fingerprint, actor: "operator" };
  const applied = await applyInstallationMigration(input);
  expect(applied).toMatchObject({ version: 1, count: 1, replayed: false });
  expect(await applyInstallationMigration(input)).toMatchObject({ version: 1, replayed: true });
  const storage = await getStorage();
  expect((await storage.getDocument("tancrm_contact", legacy.id))?.doc.siteId).toBe("site-a");
  expect((await storage.getDocument("tancrm_contact", bound.id))?.doc.siteId).toBe("site-b");
  await closeStore();
  configure();
  expect(
    await restoreInstallationMigration({ fingerprint: preview.fingerprint, actor: "operator" }),
  ).toMatchObject({ version: 0, count: 1 });
  expect(
    await restoreInstallationMigration({ fingerprint: preview.fingerprint, actor: "operator" }),
  ).toMatchObject({ version: 0, replayed: true });
  const restored = await (await getStorage()).getDocument("tancrm_contact", legacy.id);
  expect(restored?.doc.siteId).toBe("");
  expect(restored?.doc._revision).toBeGreaterThan(legacy.revision);
  await expect(exportPublicCmsContent(["tancrm_installation_migration"])).rejects.toThrow();
  expect(JSON.stringify(await exportPublicCmsContent([]))).not.toContain("legacy@example.test");
});
it("rejects changed records and never partially applies a stale mapping", async () => {
  const a = await saveContact(
    { name: "A", email: "migration-a@example.test", status: "lead" },
    "fixture",
  );
  const b = await saveContact(
    { name: "B", email: "migration-b@example.test", status: "lead" },
    "fixture",
  );
  const bindings = [
    { id: a.id, siteId: "site-a", revision: a.revision },
    { id: b.id, siteId: "site-b", revision: b.revision },
  ];
  const preview = await previewInstallationMigration(bindings);
  await saveContact({ name: "Changed", email: b.email, status: "lead" }, "fixture", {
    id: b.id,
    revision: b.revision,
  });
  await expect(
    applyInstallationMigration({ bindings, fingerprint: preview.fingerprint, actor: "operator" }),
  ).rejects.toThrow();
  expect((await (await getStorage()).getDocument("tancrm_contact", a.id))?.doc.siteId).toBe("");
});

it("rolls back contact changes when the private journal cannot be written", async () => {
  const contact = await saveContact(
    { name: "A", email: "rollback@example.test", status: "lead" },
    "fixture",
  );
  const bindings = [{ id: contact.id, siteId: "site-a", revision: contact.revision }];
  const preview = await previewInstallationMigration(bindings);
  const storage = await getStorage();
  const transaction = storage.transaction.bind(storage);
  const mock = vi.spyOn(storage, "transaction").mockImplementation(async (fn) =>
    transaction(async (tx) => {
      const put = tx.putDocument.bind(tx);
      const fault = vi.spyOn(tx, "putDocument").mockImplementation(async (record, index) => {
        if (record.collection === "tancrm_installation_migration") {
          throw new Error("Injected journal failure");
        }
        return put(record, index);
      });
      try {
        return await fn(tx);
      } finally {
        fault.mockRestore();
      }
    }),
  );
  try {
    await expect(
      applyInstallationMigration({ bindings, fingerprint: preview.fingerprint, actor: "operator" }),
    ).rejects.toThrow("Injected journal failure");
  } finally {
    mock.mockRestore();
  }
  expect((await storage.getDocument("tancrm_contact", contact.id))?.doc).toMatchObject({
    siteId: "",
    _revision: contact.revision,
  });
  expect(
    await storage.getDocument("tancrm_installation_migration", "installation-version"),
  ).toBeNull();
});

it("refuses restoration after an intervening edit and keeps the applied journal", async () => {
  const contact = await saveContact(
    { name: "A", email: "restore@example.test", status: "lead" },
    "fixture",
  );
  const bindings = [{ id: contact.id, siteId: "site-a", revision: contact.revision }];
  const preview = await previewInstallationMigration(bindings);
  await applyInstallationMigration({
    bindings,
    fingerprint: preview.fingerprint,
    actor: "operator",
  });
  const edited = await saveContact(
    { name: "Edited", email: contact.email, status: "lead" },
    "fixture",
    { id: contact.id, revision: contact.revision + 1 },
    "site-a",
  );
  expect(edited.revision).toBeGreaterThan(contact.revision + 1);
  await expect(
    restoreInstallationMigration({ fingerprint: preview.fingerprint, actor: "restorer" }),
  ).rejects.toThrow();
  const storage = await getStorage();
  expect((await storage.getDocument("tancrm_contact", contact.id))?.doc).toMatchObject({
    siteId: "site-a",
    name: "Edited",
  });
  expect(
    (await storage.getDocument("tancrm_installation_migration", "migration-" + preview.fingerprint))
      ?.doc.payload,
  ).toMatchObject({ state: "applied", appliedBy: "operator" });
});

it("keeps separate audit journals across empty upgrade cycles", async () => {
  const first = await previewInstallationMigration([]);
  await applyInstallationMigration({
    bindings: [],
    fingerprint: first.fingerprint,
    actor: "operator",
  });
  await restoreInstallationMigration({ fingerprint: first.fingerprint, actor: "restorer" });
  const second = await previewInstallationMigration([]);
  expect(second.fingerprint).not.toBe(first.fingerprint);
  const storage = await getStorage();
  expect(
    (await storage.getDocument("tancrm_installation_migration", "migration-" + first.fingerprint))
      ?.doc.payload,
  ).toMatchObject({ appliedBy: "operator", restoredBy: "restorer", state: "restored" });
});

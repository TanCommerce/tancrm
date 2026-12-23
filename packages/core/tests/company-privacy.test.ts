import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition, defineCollection } from "@tanstack/cms-core/definition";
import { closeStore, getStorage, listCollectionsMeta } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { companyAssociationCollection, companyCollection } from "../src/company-model.ts";
import { contactCollection, tancrmDefinition } from "../src/definition.ts";
import { tancrm } from "../src/index.ts";

const origin = "https://company-host.example.test";
const companyId = "00000000-0000-4000-8000-000000000001";
const contactId = "00000000-0000-4000-8000-000000000002";
const associationId = "00000000-0000-4000-8000-000000000003";
const companyEmail = "private-company@example.test";
let dataDir = "";

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "tancrm-company-privacy-"));
  const article = defineCollection({
    name: "article",
    label: "Articles",
    titleField: "title",
    fields: [{ name: "title", label: "Title", type: "text", required: true }],
  });
  defineCms(defineCmsDefinition({ collections: [article], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir,
    storage: createPgliteStorage,
    auth: {
      getUser: () => ({ id: "company-staff", role: "admin" }),
    },
    plugins: [tancrm({ authorize: () => true, resolveSiteId: () => "site-a" })],
    webhooks: [
      {
        url: "https://webhook.example.test/company",
        events: ["document.created", "document.updated"],
        collections: [companyCollection.name, companyAssociationCollection.name],
      },
    ],
  });

  const storage = await getStorage();
  await storage.transaction(async (tx) => {
    await tx.lockCollection?.(companyCollection.name);
    await tx.lockCollection?.(companyAssociationCollection.name);
    await tx.putDocument(
      {
        collection: companyCollection.name,
        id: companyId,
        doc: {
          siteId: "site-a",
          name: "Private Northwind",
          status: "customer",
          email: companyEmail,
          address1: "Private street",
          createdAt: "2026-12-21T19:00:00.000Z",
          updatedAt: "2026-12-21T19:00:00.000Z",
          createdBy: "company-staff",
          updatedBy: "company-staff",
          _revision: 1,
        },
        updatedAt: "2026-12-21T19:00:00.000Z",
      },
      {
        published: false,
        locale: "en",
        slug: null,
        title: companyId,
        publishAt: null,
        unpublishAt: null,
        deletedAt: null,
      },
    );
    await tx.putDocument(
      {
        collection: companyAssociationCollection.name,
        id: associationId,
        doc: {
          siteId: "site-a",
          contactId,
          companyId,
          state: "active",
          createdAt: "2026-12-21T19:00:00.000Z",
          createdBy: "company-staff",
          _revision: 1,
        },
        updatedAt: "2026-12-21T19:00:00.000Z",
      },
      {
        published: false,
        locale: "en",
        slug: null,
        title: associationId,
        publishAt: null,
        unpublishAt: null,
        deletedAt: null,
      },
    );
    await tx.putDocument(
      {
        collection: contactCollection.name,
        id: contactId,
        doc: {
          name: "Private linked person",
          email: "private-person@example.test",
          status: "customer",
          _revision: 1,
        },
        updatedAt: "2026-12-21T19:00:00.000Z",
      },
      {
        published: false,
        locale: "en",
        slug: null,
        title: contactId,
        publishAt: null,
        unpublishAt: null,
        deletedAt: null,
      },
    );
  });
});

afterAll(async () => {
  await closeStore();
  if (dataDir) {
    await rm(dataDir, { recursive: true, force: true });
  }
});

function generic(name: string, input: object) {
  const url = new URL(`/api/cms/v1/ops/${name}`, origin);
  url.searchParams.set("input", JSON.stringify(input));
  return createCmsApiHandler()(
    new Request(url, {
      method: "GET",
      headers: {
        origin,
        "x-cms-read-mode": "edit",
      },
    }),
  );
}

it("keeps company and association records out of generic metadata and reads", async () => {
  const names = listCollectionsMeta().map(({ name }) => name);
  expect(names).not.toContain(companyCollection.name);
  expect(names).not.toContain(companyAssociationCollection.name);

  for (const [operation, input] of [
    ["get", { collection: companyCollection.name, id: companyId }],
    ["list", { collection: companyCollection.name }],
    ["search", { collection: companyAssociationCollection.name, query: "Private Northwind" }],
  ] as const) {
    const response = await generic(operation, input);
    const body = await response.text();
    expect(body).not.toContain(companyEmail);
    expect(body).not.toContain("Private Northwind");
    expect(body).not.toContain(contactId);
    expect(body).not.toContain(associationId);
  }
});

it("rejects generic writes and creates no audit or webhook effect", async () => {
  const url = new URL("/api/cms/v1/ops/save", origin);
  const response = await createCmsApiHandler()(
    new Request(url, {
      method: "POST",
      headers: { origin, "content-type": "application/json", "x-cms-read-mode": "edit" },
      body: JSON.stringify({
        collection: companyCollection.name,
        id: companyId,
        doc: { name: "Changed through generic CMS", email: companyEmail, published: true },
      }),
    }),
  );
  const text = await response.text();
  expect([400, 401, 403]).toContain(response.status);
  expect(text).not.toContain(companyEmail);
  expect(text).not.toContain("Changed through generic CMS");

  const storage = await getStorage();
  expect(await storage.listAudit()).not.toContainEqual(
    expect.objectContaining({ docId: companyId }),
  );
  expect(await storage.listPending()).toEqual([]);
  expect(await storage.getDocument(companyCollection.name, companyId)).toMatchObject({
    doc: { name: "Private Northwind", email: companyEmail },
  });
});

it("keeps a removed company, its closed relationship and linked person private", async () => {
  const response = await createCmsApiHandler()(
    new Request(new URL("/api/cms/v1/ops/tancrmRemoveCompany", origin), {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify({ id: companyId, revision: 1 }),
    }),
  );
  expect(response.status).toBe(200);
  const storage = await getStorage();
  expect(await storage.getDocument(companyCollection.name, companyId)).toMatchObject({
    doc: { name: "Private Northwind", deletedBy: "company-staff" },
  });
  expect(await storage.getDocument(companyAssociationCollection.name, associationId)).toMatchObject(
    {
      doc: { state: "removed", removedBy: "company-staff" },
    },
  );
  for (const [operation, input] of [
    ["get", { collection: companyCollection.name, id: companyId }],
    ["list", { collection: companyCollection.name }],
    ["search", { collection: companyAssociationCollection.name, query: companyId }],
  ] as const) {
    const hidden = await generic(operation, input);
    const body = await hidden.text();
    expect(body).not.toContain(companyEmail);
    expect(body).not.toContain("Private Northwind");
    expect(body).not.toContain(contactId);
    expect(body).not.toContain(associationId);
  }
  expect(await storage.listAudit()).toEqual([]);
  expect(await storage.listPending()).toEqual([]);
});

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition, defineCollection } from "@tanstack/cms-core/definition";
import { closeStore, getStorage } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { z } from "zod";
import { tancrmDefinition } from "../src/definition.ts";
import { tancrm } from "../src/index.ts";

const origin = "https://host.example.test";
const companyCollection = "tancrm_company";
const record = z.strictObject({
  id: z.uuid(),
  siteId: z.string(),
  name: z.string(),
  status: z.enum(["lead", "customer"]),
  email: z.string().optional(),
  address1: z.string().optional(),
  address2: z.string().optional(),
  city: z.string().optional(),
  county: z.string().optional(),
  postcode: z.string().optional(),
  country: z.string().optional(),
  secondaryAddress1: z.string().optional(),
  secondaryAddress2: z.string().optional(),
  secondaryCity: z.string().optional(),
  secondaryCounty: z.string().optional(),
  secondaryPostcode: z.string().optional(),
  secondaryCountry: z.string().optional(),
  mainPhone: z.string().optional(),
  secondaryPhone: z.string().optional(),
  twitter: z.string().optional(),
  linkedin: z.string().optional(),
  facebook: z.string().optional(),
  revision: z.int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  updatedAt: z.iso.datetime({ offset: true }),
  createdBy: z.string(),
  updatedBy: z.string(),
  deletedAt: z.iso.datetime({ offset: true }).optional(),
  deletedBy: z.string().optional(),
});
const companyResult = z.strictObject({ result: record });
type Grant = "read" | "write";
const cmsRole = {
  none: "cms-none",
  read: "cms-reader",
  write: "cms-writer",
  both: "cms-staff",
} as const;
const crmGrants = new Map<string, Set<Grant>>();
const staffGrants = new Set<Grant>();
let dataDir: string;

function setup() {
  const host = defineCollection({
    name: "article",
    label: "Articles",
    titleField: "title",
    fields: [{ name: "title", label: "Title", type: "text", required: true }],
  });
  defineCms(defineCmsDefinition({ collections: [host], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    roles: {
      "cms-none": [],
      "cms-reader": ["content.read"],
      "cms-writer": ["content.write"],
      "cms-staff": ["content.read", "content.write"],
    },
    dataDir,
    storage: createPgliteStorage,
    auth: {
      getUser: ({ request }) => {
        const id = request?.headers.get("x-test-staff");
        if (!id) {
          return null;
        }
        const matrix = /^matrix-(none|read|write|both)-(none|read|write|both)$/.exec(id);
        if (matrix) {
          return { id, role: cmsRole[matrix[1] as keyof typeof cmsRole] };
        }
        if (id === "company-only") {
          return {
            user: { id, role: "admin" },
            isAuthenticated: true,
            isAdmin: false,
            scope: { collections: [companyCollection] },
          };
        }
        if (id === "contact-only") {
          return {
            user: { id, role: "admin" },
            isAuthenticated: true,
            isAdmin: false,
            scope: { collections: ["tancrm_contact"] },
          };
        }
        if (["writer", "reader", "staff", "scoped"].includes(id)) {
          return { id, role: id === "scoped" ? "admin" : "admin" };
        }
        return null;
      },
    },
    plugins: [
      tancrm({
        authorize: ({ userId, action }) =>
          userId === "writer" ||
          (userId === "reader" && action === "read") ||
          userId === "company-only" ||
          userId === "contact-only" ||
          (userId === "staff" && staffGrants.has(action)) ||
          crmGrants.get(userId)?.has(action) === true,
        resolveSiteId: ({ request }) => request?.headers.get("x-test-site") ?? "site-one",
      }),
    ],
  });
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "tancrm-companies-test-"));
  setup();
});
afterAll(async () => {
  await closeStore();
  if (dataDir) {
    await rm(dataDir, { recursive: true, force: true });
  }
});

function call(name: string, input: object, user = "writer", siteId = "site-one") {
  return createCmsApiHandler()(
    new Request(new URL("/api/cms/v1/ops/" + name, origin), {
      method: "POST",
      headers: {
        "x-test-staff": user,
        "x-test-site": siteId,
        origin,
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    }),
  );
}

async function create(input: object) {
  const response = await call("tancrmCreateCompany", input);
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return companyResult.parse(body).result;
}

it("creates a private lead, returns a stable record, searches literally and updates by revision", async () => {
  const contactResponse = await call("tancrmCreateContact", {
    name: "Unchanged contact",
    email: "unchanged-contact@example.test",
  });
  expect(contactResponse.status).toBe(200);
  const storage = await getStorage();
  const contactsBefore = await storage.queryDocuments({
    collections: ["tancrm_contact"],
    includeDeleted: true,
    sort: { field: "id", dir: "asc" },
    limit: 100,
  });
  const saved = await create({
    name: " Acme %_ North ",
    email: " SALES@ACME.EXAMPLE.TEST ",
    address1: "Main office",
  });
  expect(saved).toMatchObject({
    name: "Acme %_ North",
    email: "sales@acme.example.test",
    status: "lead",
    revision: 1,
    siteId: "site-one",
  });
  expect(await (await call("tancrmGetCompany", { id: saved.id }, "reader")).json()).toEqual({
    result: saved,
  });
  const found = await call("tancrmSearchCompanies", { query: "%_", limit: 1 }, "reader");
  expect(await found.json()).toEqual({ result: { items: [saved], hasMore: false } });
  const editedResponse = await call("tancrmUpdateCompany", {
    id: saved.id,
    revision: saved.revision,
    name: "Acme North",
    city: "Lagos",
  });
  expect(editedResponse.status).toBe(200);
  const edited = companyResult.parse(await editedResponse.json()).result;
  const { updatedAt: previousUpdate, ...savedExceptUpdate } = saved;
  expect(edited).toMatchObject({
    ...savedExceptUpdate,
    name: "Acme North",
    city: "Lagos",
    revision: 2,
    updatedBy: "writer",
  });
  expect(Date.parse(edited.updatedAt)).toBeGreaterThanOrEqual(Date.parse(previousUpdate));
  expect(
    (
      await call("tancrmUpdateCompany", {
        id: saved.id,
        revision: saved.revision,
        name: "Stale overwrite",
        status: saved.status,
        email: saved.email,
      })
    ).status,
  ).toBe(409);
  await expect(
    call("tancrmGetCompany", { id: saved.id }, "reader").then((r) => r.json()),
  ).resolves.toEqual({
    result: edited,
  });
  expect(
    await storage.queryDocuments({
      collections: ["tancrm_contact"],
      includeDeleted: true,
      sort: { field: "id", dir: "asc" },
      limit: 100,
    }),
  ).toEqual(contactsBefore);
  expect(await storage.listRevisions(companyCollection, saved.id)).toEqual([]);
  expect(await storage.listAudit()).not.toContainEqual(
    expect.objectContaining({ docId: saved.id }),
  );
});

it("rejects malformed fields, unsupported status, cross-site lookup and unknown input without disclosure", async () => {
  const saved = await create({ name: "Private company", email: "private@company.test" });
  const before = await (
    await getStorage()
  ).queryDocuments({
    collections: [companyCollection],
    limit: 100,
  });
  for (const bad of [
    { name: " " },
    { name: "Bad", email: "not-email" },
    { name: "Bad", status: "prospect" },
    { name: "Bad", city: "x".repeat(121) },
    { name: "Bad", siteId: "attacker-site" },
    { name: "Bad", owner: "attacker" },
  ]) {
    const response = await call("tancrmCreateCompany", bad);
    expect(response.status).toBe(400);
  }
  const crossSite = await call("tancrmGetCompany", { id: saved.id }, "reader", "site-two");
  expect([403, 404]).toContain(crossSite.status);
  expect(await crossSite.text()).not.toContain(saved.name);
  expect((await call("tancrmSearchCompanies", { limit: 101 }, "reader")).status).toBe(400);
  expect((await call("tancrmSearchCompanies", { query: "x".repeat(161) }, "reader")).status).toBe(
    400,
  );
  const storage = await getStorage();
  const rows = await storage.queryDocuments({ collections: [companyCollection], limit: 100 });
  expect(rows.total).toBe(before.total);
});

it.each(["company-only", "contact-only"] as const)(
  "%s scoped sessions are checked against the company operation collection",
  async (user) => {
    const saved = await create({ name: "Scoped company" });
    const response = await call("tancrmGetCompany", { id: saved.id }, user);
    if (user === "company-only") {
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ result: saved });
      expect((await call("tancrmCreateCompany", { name: "Collection scoped" }, user)).status).toBe(
        200,
      );
    } else {
      expect(response.status).toBe(403);
      expect(await response.text()).not.toContain(saved.name);
      expect(
        (await call("tancrmCreateCompany", { name: "Should stay private" }, user)).status,
      ).toBe(403);
    }
  },
);

const matrix = ["none", "read", "write", "both"] as const;
for (const cms of matrix) {
  for (const crm of matrix) {
    const user = `matrix-${cms}-${crm}`;
    const crmActions = new Set<Grant>(
      crm === "none"
        ? []
        : crm === "read"
          ? ["read"]
          : crm === "write"
            ? ["write"]
            : ["read", "write"],
    );
    crmGrants.set(user, crmActions);
    it(`${cms} CMS and ${crm} CRM grants enforce read and mutation requirements`, async () => {
      const seed = await create({ name: `Matrix seed ${user}` });
      const before = await (
        await getStorage()
      ).queryDocuments({
        collections: [companyCollection],
        sort: { field: "id", dir: "asc" },
        limit: 100,
      });
      const canRead = (cms === "read" || cms === "both") && (crm === "read" || crm === "both");
      const canWrite = cms === "both" && crm === "both";
      const read = await call("tancrmGetCompany", { id: seed.id }, user);
      expect(read.status).toBe(canRead ? 200 : 403);
      const search = await call("tancrmSearchCompanies", { query: `Matrix seed ${user}` }, user);
      expect(search.status).toBe(canRead ? 200 : 403);
      const write = await call("tancrmCreateCompany", { name: `Matrix new ${user}` }, user);
      expect(write.status).toBe(canWrite ? 200 : 403);
      const update = await call(
        "tancrmUpdateCompany",
        { id: seed.id, revision: seed.revision, name: `Matrix updated ${user}` },
        user,
      );
      expect(update.status).toBe(canWrite ? 200 : 403);
      if (!canWrite) {
        const after = await (
          await getStorage()
        ).queryDocuments({
          collections: [companyCollection],
          sort: { field: "id", dir: "asc" },
          limit: 100,
        });
        expect(after).toEqual(before);
      }
    });
  }
}

it("pages literal company results in stable ID order", async () => {
  const term = `Stable page ${crypto.randomUUID()}`;
  const created = [];
  for (const name of [term + " C", term + " A", term + " B"]) {
    created.push(await create({ name }));
  }
  const expected = [...created].sort((left, right) => left.id.localeCompare(right.id));
  const first = await call("tancrmSearchCompanies", { query: term, offset: 0, limit: 2 }, "reader");
  const second = await call(
    "tancrmSearchCompanies",
    { query: term, offset: 2, limit: 2 },
    "reader",
  );
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  expect(await first.json()).toEqual({ result: { items: expected.slice(0, 2), hasMore: true } });
  expect(await second.json()).toEqual({ result: { items: expected.slice(2), hasMore: false } });
});

it("rejects unsupported atomic storage before changing the company collection", async () => {
  const storage = await getStorage();
  const before = await storage.queryDocuments({
    collections: [companyCollection],
    includeDeleted: true,
    sort: { field: "id", dir: "asc" },
    limit: 1000,
  });
  const descriptor = Object.getOwnPropertyDescriptor(storage, "transactionMode");
  if (!descriptor) {
    throw new Error("Fixture needs an explicit transaction mode.");
  }
  try {
    Object.defineProperty(storage, "transactionMode", { value: "batch", configurable: true });
    const response = await call("tancrmCreateCompany", { name: "Must not save" });
    expect(response.status).toBe(501);
  } finally {
    Object.defineProperty(storage, "transactionMode", descriptor);
  }
  expect(
    await storage.queryDocuments({
      collections: [companyCollection],
      includeDeleted: true,
      sort: { field: "id", dir: "asc" },
      limit: 1000,
    }),
  ).toEqual(before);
});

it("keeps company data private from generic CMS reads and events", async () => {
  const saved = await create({ name: "Private generic surface", email: "private@generic.test" });
  const api = createCmsApiHandler();
  const generic = (name: string, input: object, method = "GET") =>
    api(
      new Request(
        new URL(
          `/api/cms/v1/ops/${name}?input=${encodeURIComponent(JSON.stringify(input))}`,
          origin,
        ),
        {
          method,
          headers: { "x-test-staff": "writer", origin },
        },
      ),
    );
  for (const [name, input] of [
    ["get", { collection: companyCollection, id: saved.id }],
    ["list", { collection: companyCollection }],
    ["search", { collection: companyCollection, query: "private" }],
  ] as const) {
    const response = await generic(name, input);
    expect(await response.text()).not.toContain(saved.email);
  }
  const storage = await getStorage();
  expect(await storage.listPending()).toEqual([]);
  expect(await storage.listRevisions(companyCollection, saved.id)).toEqual([]);
  expect(await storage.listAudit()).not.toContainEqual(
    expect.objectContaining({ docId: saved.id }),
  );
});

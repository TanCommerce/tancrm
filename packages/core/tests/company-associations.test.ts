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
import { companyAssociationCollection, companyCollection } from "../src/company-model.ts";
import { contactCollection, tancrmDefinition } from "../src/definition.ts";
import { tancrm } from "../src/index.ts";

const origin = "https://host.example.test";
const associationCollection = companyAssociationCollection.name;
type Grant = "read" | "write";
const roles = {
  none: "crm-none",
  read: "crm-read",
  write: "crm-write",
  both: "crm-staff",
} as const;
const grants = new Map<string, Set<Grant>>();
const staffGrants = new Set<Grant>();
let dataDir: string;

const association = z.strictObject({
  id: z.uuid(),
  siteId: z.string(),
  contactId: z.uuid(),
  companyId: z.uuid(),
  state: z.enum(["active", "removed"]),
  revision: z.int().positive(),
  createdAt: z.iso.datetime({ offset: true }),
  createdBy: z.string(),
  removedAt: z.iso.datetime({ offset: true }).optional(),
  removedBy: z.string().optional(),
});
const associationResult = z.strictObject({ result: association });
const page = z.object({
  result: z.object({
    items: z.array(
      z.object({
        associationId: z.uuid(),
        associationRevision: z.int().positive(),
        companyId: z.uuid(),
      }),
    ),
    hasMore: z.boolean(),
  }),
});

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
      "crm-none": [],
      "crm-read": ["content.read"],
      "crm-write": ["content.write"],
      "crm-staff": ["content.read", "content.write"],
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
          return { id, role: roles[matrix[1] as keyof typeof roles] };
        }
        if (id === "all-scopes") {
          return {
            user: { id, role: "admin" },
            isAuthenticated: true,
            isAdmin: false,
            scope: {
              collections: [contactCollection.name, companyCollection.name, associationCollection],
            },
          };
        }
        if (id === "company-only") {
          return {
            user: { id, role: "admin" },
            isAuthenticated: true,
            isAdmin: false,
            scope: { collections: [companyCollection.name] },
          };
        }
        if (id === "contact-only") {
          return {
            user: { id, role: "admin" },
            isAuthenticated: true,
            isAdmin: false,
            scope: { collections: [contactCollection.name] },
          };
        }
        if (["writer", "reader", "staff"].includes(id)) {
          return { id, role: "admin" };
        }
        return null;
      },
    },
    plugins: [
      tancrm({
        authorize: ({ userId, action }) =>
          userId === "writer" ||
          (userId === "reader" && action === "read") ||
          userId === "all-scopes" ||
          userId === "company-only" ||
          userId === "contact-only" ||
          (userId === "staff" && staffGrants.has(action)) ||
          grants.get(userId)?.has(action) === true,
        resolveSiteId: ({ request }) => request?.headers.get("x-test-site") ?? "site-one",
      }),
    ],
  });
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "tancrm-company-association-test-"));
  setup();
});
afterAll(async () => {
  await closeStore();
  if (dataDir) {
    await rm(dataDir, { recursive: true, force: true });
  }
});

function call(name: string, input: object, user = "writer", site = "site-one") {
  return createCmsApiHandler()(
    new Request(new URL("/api/cms/v1/ops/" + name, origin), {
      method: "POST",
      headers: {
        "x-test-staff": user,
        "x-test-site": site,
        origin,
        "content-type": "application/json",
      },
      body: JSON.stringify(input),
    }),
  );
}

async function createCompany(name: string, site = "site-one") {
  const response = await call("tancrmCreateCompany", { name }, "writer", site);
  expect(response.status).toBe(200);
  return ((await response.json()) as { result: { id: string; revision: number; name: string } })
    .result;
}

async function createContact(name: string) {
  const response = await call("tancrmCreateContact", {
    name,
    email: crypto.randomUUID() + "@example.test",
  });
  expect(response.status).toBe(200);
  return (
    (await response.json()) as {
      result: { id: string; name: string; email: string; status: string };
    }
  ).result;
}

async function associate(contactId: string, companyId: string, user = "writer", site = "site-one") {
  return call("tancrmAssociateCompany", { contactId, companyId }, user, site);
}

async function associationState() {
  return (await getStorage()).queryDocuments({
    collections: [associationCollection],
    includeDeleted: true,
    sort: { field: "id", dir: "asc" },
    limit: 1000,
  });
}

it("links one person to multiple companies, removes one pair and re-adds without changing the other", async () => {
  const person = await createContact("Multi-company person");
  const first = await createCompany("First company");
  const second = await createCompany("Second company");
  const firstLinkResponse = await associate(person.id, first.id);
  expect(firstLinkResponse.status).toBe(200);
  const firstLink = associationResult.parse(await firstLinkResponse.json()).result;
  const repeated = associationResult.parse(
    await (await associate(person.id, first.id)).json(),
  ).result;
  expect(repeated).toEqual(firstLink);
  const secondLink = associationResult.parse(
    await (await associate(person.id, second.id)).json(),
  ).result;
  expect(secondLink.id).not.toBe(firstLink.id);

  const listed = page.parse(
    await (
      await call("tancrmContactCompanies", { contactId: person.id, limit: 100 }, "reader")
    ).json(),
  ).result;
  expect(listed.items.map((row) => row.companyId).sort()).toEqual([first.id, second.id].sort());
  expect(listed.items).toHaveLength(2);

  const removedResponse = await call("tancrmUnlinkCompany", {
    id: firstLink.id,
    revision: firstLink.revision,
  });
  const removed = associationResult.parse(await removedResponse.json()).result;
  expect(removed).toMatchObject({
    id: firstLink.id,
    state: "removed",
    revision: firstLink.revision + 1,
    removedBy: "writer",
  });
  expect(removed.removedAt).toBeTruthy();
  const otherAfterUnlink = page.parse(
    await (await call("tancrmContactCompanies", { contactId: person.id }, "reader")).json(),
  ).result.items;
  expect(otherAfterUnlink.map((row) => row.companyId)).toEqual([second.id]);

  const readded = associationResult.parse(
    await (await associate(person.id, first.id)).json(),
  ).result;
  expect(readded.id).not.toBe(firstLink.id);
  expect(readded.state).toBe("active");
  const all = page.parse(
    await (await call("tancrmContactCompanies", { contactId: person.id }, "reader")).json(),
  ).result.items;
  expect(new Set(all.map((row) => row.companyId))).toEqual(new Set([first.id, second.id]));
  expect(await (await call("tancrmGetContact", { id: person.id }, "reader")).json()).toMatchObject({
    result: person,
  });
});

it("returns safe empty errors for missing and cross-site relationship IDs", async () => {
  const person = await createContact("Scoped person");
  const company = await createCompany("Other site company", "site-two");
  const before = await associationState();
  for (const response of [
    await associate(person.id, company.id),
    await associate(crypto.randomUUID(), company.id),
    await associate(person.id, crypto.randomUUID()),
  ]) {
    expect([403, 404]).toContain(response.status);
    expect(await response.text()).not.toContain(person.email);
  }
  expect(await associationState()).toEqual(before);
});

it("only links an explicitly selected stable contact ID and company ID", async () => {
  const one = await createContact("Same email one");
  const two = await createContact("Same email two");
  const company = await createCompany("Explicit company");
  const first = associationResult.parse(await (await associate(one.id, company.id)).json()).result;
  const second = associationResult.parse(await (await associate(two.id, company.id)).json()).result;
  expect(first.contactId).toBe(one.id);
  expect(second.contactId).toBe(two.id);
  const people = await call(
    "tancrmCompanyContacts",
    { companyId: company.id, limit: 100 },
    "reader",
  );
  expect(people.status).toBe(200);
  const rows = (await people.json()) as {
    result: { items: Array<{ contactId: string; name: string; email: string }> };
  };
  expect(rows.result.items.map((row) => row.contactId).sort()).toEqual([one.id, two.id].sort());
  expect(rows.result.items.every((row) => row.name && row.email)).toBe(true);
});

it("fails stale, unauthorized, read-only and scoped operations without changing records", async () => {
  const person = await createContact("Guarded link person");
  const company = await createCompany("Guarded link company");
  const linked = associationResult.parse(
    await (await associate(person.id, company.id)).json(),
  ).result;
  const before = await associationState();
  expect(
    (await call("tancrmUnlinkCompany", { id: linked.id, revision: linked.revision + 1 })).status,
  ).toBe(409);
  for (const user of ["reader", "company-only", "contact-only"]) {
    const denied = await associate(person.id, company.id, user);
    expect([401, 403], user).toContain(denied.status);
    expect(await denied.text()).not.toContain(person.email);
  }
  const scoped = await call("tancrmContactCompanies", { contactId: person.id }, "all-scopes");
  expect(scoped.status).toBe(200);
  expect(await associationState()).toEqual(before);
});

it("makes concurrent repeated adds converge to one active pair", async () => {
  const person = await createContact("Concurrent pair");
  const company = await createCompany("Concurrent target");
  const responses = await Promise.all([
    associate(person.id, company.id),
    associate(person.id, company.id),
    associate(person.id, company.id),
  ]);
  expect(responses.map((response) => response.status)).toEqual([200, 200, 200]);
  const records = await associationState();
  const active = records.items.filter(
    (item) =>
      item.doc.state === "active" &&
      item.doc.contactId === person.id &&
      item.doc.companyId === company.id,
  );
  expect(active).toHaveLength(1);
  const ids = await Promise.all(
    responses.map(async (response) => associationResult.parse(await response.json()).result.id),
  );
  expect(new Set(ids)).toEqual(new Set([active[0].id]));
});

it("rejects unsupported storage before making an association write", async () => {
  const person = await createContact("Storage person");
  const company = await createCompany("Storage company");
  const storage = await getStorage();
  const before = await associationState();
  const descriptor = Object.getOwnPropertyDescriptor(storage, "transactionMode");
  if (!descriptor) {
    throw new Error("Fixture needs an explicit transaction mode.");
  }
  try {
    Object.defineProperty(storage, "transactionMode", { value: "batch", configurable: true });
    expect((await associate(person.id, company.id)).status).toBe(501);
  } finally {
    Object.defineProperty(storage, "transactionMode", descriptor);
  }
  expect(await associationState()).toEqual(before);
});

it("lists associated people and companies in stable pages without duplicate relationships", async () => {
  const company = await createCompany("Paged company");
  const otherCompany = await createCompany("Second paged company");
  const people = [
    await createContact("Paged person C"),
    await createContact("Paged person A"),
    await createContact("Paged person B"),
  ];
  const links = [];
  for (const person of people) {
    links.push(
      associationResult.parse(await (await associate(person.id, company.id)).json()).result,
    );
  }
  await associate(people[0].id, otherCompany.id);
  const expected = [...links].sort((left, right) => left.id.localeCompare(right.id));
  const first = await call(
    "tancrmCompanyContacts",
    { companyId: company.id, offset: 0, limit: 2 },
    "reader",
  );
  const second = await call(
    "tancrmCompanyContacts",
    { companyId: company.id, offset: 2, limit: 2 },
    "reader",
  );
  expect(first.status).toBe(200);
  expect(second.status).toBe(200);
  const firstResult = (await first.json()) as {
    result: { items: Array<{ associationId: string; contactId: string }>; hasMore: boolean };
  };
  const secondResult = (await second.json()) as {
    result: { items: Array<{ associationId: string; contactId: string }>; hasMore: boolean };
  };
  expect(firstResult.result.items.map((item) => item.associationId)).toEqual(
    expected.slice(0, 2).map((item) => item.id),
  );
  expect(secondResult.result.items.map((item) => item.associationId)).toEqual(
    expected.slice(2).map((item) => item.id),
  );
  expect(firstResult.result.items.map((item) => item.contactId)).toEqual(
    expected.slice(0, 2).map((item) => item.contactId),
  );
  expect(firstResult.result.hasMore).toBe(true);
  expect(secondResult.result.hasMore).toBe(false);

  const contactPage = await call(
    "tancrmContactCompanies",
    {
      contactId: people[0].id,
      offset: 0,
      limit: 1,
    },
    "reader",
  );
  expect(contactPage.status).toBe(200);
  const contactResult = (await contactPage.json()) as {
    result: { items: Array<{ companyId: string }>; hasMore: boolean };
  };
  expect(contactResult.result.items).toHaveLength(1);
  expect(contactResult.result.hasMore).toBe(true);
  const contactNext = await call(
    "tancrmContactCompanies",
    {
      contactId: people[0].id,
      offset: 1,
      limit: 1,
    },
    "reader",
  );
  const contactNextResult = (await contactNext.json()) as {
    result: { items: Array<{ companyId: string }>; hasMore: boolean };
  };
  expect(contactNextResult.result.items).toHaveLength(1);
  expect(contactNextResult.result.hasMore).toBe(false);
  expect(
    new Set([contactResult.result.items[0].companyId, contactNextResult.result.items[0].companyId]),
  ).toEqual(new Set([company.id, otherCompany.id]));
});

it("removes a company and closes only its links while preserving every contact and other link", async () => {
  const person = await createContact("Preserved company person");
  const anotherPerson = await createContact("Also preserved");
  const target = await createCompany("Company to remove");
  const other = await createCompany("Company to keep");
  const targetFirst = associationResult.parse(
    await (await associate(person.id, target.id)).json(),
  ).result;
  const targetSecond = associationResult.parse(
    await (await associate(anotherPerson.id, target.id)).json(),
  ).result;
  const otherLink = associationResult.parse(
    await (await associate(person.id, other.id)).json(),
  ).result;
  const storage = await getStorage();
  const contactsBefore = await storage.queryDocuments({
    collections: [contactCollection.name],
    includeDeleted: true,
    sort: { field: "id", dir: "asc" },
    limit: 100,
  });
  const beforeRemoval = await associationState();
  const stale = await call("tancrmRemoveCompany", { id: target.id, revision: target.revision + 1 });
  expect(stale.status).toBe(409);
  expect(await associationState()).toEqual(beforeRemoval);

  const removedResponse = await call("tancrmRemoveCompany", {
    id: target.id,
    revision: target.revision,
  });
  expect(removedResponse.status).toBe(200);
  const removed = (await removedResponse.json()) as {
    result: { id: string; revision: number; deletedAt: string; deletedBy: string };
  };
  expect(removed.result).toMatchObject({
    id: target.id,
    revision: target.revision + 1,
    deletedBy: "writer",
  });
  expect(removed.result.deletedAt).toBeTruthy();
  expect((await call("tancrmGetCompany", { id: target.id }, "reader")).status).toBe(404);
  expect((await call("tancrmContactCompanies", { contactId: person.id }, "reader")).status).toBe(
    200,
  );
  const keptLinks = page.parse(
    await (await call("tancrmContactCompanies", { contactId: person.id }, "reader")).json(),
  ).result.items;
  expect(keptLinks.map((row) => row.companyId)).toEqual([other.id]);
  const records = await associationState();
  for (const id of [targetFirst.id, targetSecond.id]) {
    const closed = records.items.find((row) => row.id === id);
    expect(closed?.doc).toMatchObject({ state: "removed", removedBy: "writer" });
    expect(closed?.doc.removedAt).toBeTruthy();
    expect(closed?.doc._revision).toBe(targetFirst.revision + 1);
  }
  expect(records.items.find((row) => row.id === otherLink.id)?.doc.state).toBe("active");
  expect(
    await storage.queryDocuments({
      collections: [contactCollection.name],
      includeDeleted: true,
      sort: { field: "id", dir: "asc" },
      limit: 100,
    }),
  ).toEqual(contactsBefore);
  expect((await associate(anotherPerson.id, target.id)).status).toBe(404);
});

it("serializes company removal against a concurrent relationship add", async () => {
  const person = await createContact("Removal race person");
  const company = await createCompany("Removal race company");
  const [removed, added] = await Promise.all([
    call("tancrmRemoveCompany", { id: company.id, revision: company.revision }),
    associate(person.id, company.id),
  ]);
  expect(removed.status).toBe(200);
  expect([200, 404]).toContain(added.status);
  const records = await associationState();
  expect(
    records.items.filter((row) => row.doc.companyId === company.id && row.doc.state === "active"),
  ).toHaveLength(0);
  expect((await call("tancrmGetContact", { id: person.id }, "reader")).status).toBe(200);
});

it("rejects company removal on unsupported storage without changing company or relationship state", async () => {
  const person = await createContact("Removal storage person");
  const company = await createCompany("Removal storage company");
  await associate(person.id, company.id);
  const storage = await getStorage();
  const beforeCompany = await storage.queryDocuments({
    collections: [companyCollection.name],
    includeDeleted: true,
    sort: { field: "id", dir: "asc" },
    limit: 100,
  });
  const beforeLinks = await associationState();
  const descriptor = Object.getOwnPropertyDescriptor(storage, "transactionMode");
  if (!descriptor) {
    throw new Error("Fixture needs an explicit transaction mode.");
  }
  try {
    Object.defineProperty(storage, "transactionMode", { value: "batch", configurable: true });
    expect(
      (await call("tancrmRemoveCompany", { id: company.id, revision: company.revision })).status,
    ).toBe(501);
  } finally {
    Object.defineProperty(storage, "transactionMode", descriptor);
  }
  expect(
    await storage.queryDocuments({
      collections: [companyCollection.name],
      includeDeleted: true,
      sort: { field: "id", dir: "asc" },
      limit: 100,
    }),
  ).toEqual(beforeCompany);
  expect(await associationState()).toEqual(beforeLinks);
});

const levels = ["none", "read", "write", "both"] as const;
for (const cms of levels) {
  for (const crm of levels) {
    const user = `matrix-${cms}-${crm}`;
    grants.set(
      user,
      new Set<Grant>(
        crm === "none"
          ? []
          : crm === "read"
            ? ["read"]
            : crm === "write"
              ? ["write"]
              : ["read", "write"],
      ),
    );
    it(`${cms} CMS and ${crm} CRM grants gate relationship reads and writes`, async () => {
      const person = await createContact(`Matrix person ${user}`);
      const company = await createCompany(`Matrix company ${user}`);
      const before = await associationState();
      const canRead = (cms === "read" || cms === "both") && (crm === "read" || crm === "both");
      const canWrite = cms === "both" && crm === "both";
      const read = await call("tancrmContactCompanies", { contactId: person.id }, user);
      expect(read.status).toBe(canRead ? 200 : 403);
      const write = await associate(person.id, company.id, user);
      expect(write.status).toBe(canWrite ? 200 : 403);
      if (!canWrite) {
        expect(await associationState()).toEqual(before);
      }
    });
  }
}

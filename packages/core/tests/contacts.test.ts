import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { CmsError, defineCms, getCmsConfig } from "@tanstack/cms-core";
import { defineCmsDefinition, defineCollection } from "@tanstack/cms-core/definition";
import { closeStore, commitDocument, deleteDocument, getStorage } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { afterAll, beforeAll, expect, it, vi } from "vite-plus/test";
import { z } from "zod";
import { tancrmDefinition } from "../src/definition.ts";
import { tancrm } from "../src/index.ts";

const origin = "https://host.example.test";
const collection = "tancrm_contact";
const lead = { name: "Sam Example", email: "sam@example.test" };
const contact = z.strictObject({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  status: z.enum(["lead", "customer"]),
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
  revision: z.int().positive(),
});
const entry = z.object({ result: contact });
let dataDir: string;
// The same authorized CMS session is reused when its independent CRM grants change.
const grants = new Set<"read" | "write">();

function setup() {
  const host = defineCollection({
    name: "article",
    label: "Articles",
    titleField: "title",
    fields: [{ name: "title", label: "Title", type: "text", required: true }],
  });
  defineCms(defineCmsDefinition({ collections: [host], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    roles: { submitter: ["content.write"] },
    dataDir,
    storage: createPgliteStorage,
    auth: {
      getUser: ({ request }) => {
        const id = request?.headers.get("x-test-staff");
        if (id === "submitter") {
          return { id: "writer", role: "submitter" };
        }
        // These fixtures deliberately reuse a granted ID to isolate each additional guard.
        if (id === "agent" || id === "key" || id === "limited" || id === "viewer") {
          return {
            user: { id: "writer", role: id === "viewer" ? "viewer" : "admin" },
            isAuthenticated: true,
            isAdmin: false,
            agent: id === "agent" ? "test-agent" : undefined,
            scope:
              id === "key"
                ? { apiKeyId: "fixture-key" }
                : id === "limited"
                  ? { collections: ["article"] }
                  : undefined,
          };
        }
        if (!id || !["reader", "writer", "editor", "staff"].includes(id)) {
          return null;
        }
        return {
          id,
          name: "Test user",
          email: id + "@example.test",
          role: id === "editor" ? "editor" : "admin",
        };
      },
    },
    plugins: [
      tancrm({
        authorize: ({ userId, action }) =>
          userId === "writer" ||
          (userId === "reader" && action === "read") ||
          (userId === "staff" && grants.has(action)),
      }),
    ],
  });
}

beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "tancrm-test-"));
  setup();
  await commitDocument("article", "welcome", { title: "Welcome", published: true });
});
afterAll(async () => {
  await closeStore();
  if (dataDir) {
    await rm(dataDir, { recursive: true, force: true });
  }
});

function call(
  name: string,
  input: object,
  user = "writer",
  method = "POST",
  requestOrigin = origin,
) {
  const url = new URL("/api/cms/v1/ops/" + name, origin);
  const headers = new Headers({
    "x-test-staff": user,
    origin: requestOrigin,
    "content-type": "application/json",
    "x-cms-read-mode": "edit",
  });
  if (method === "GET") {
    url.searchParams.set("input", JSON.stringify(input));
  }
  return createCmsApiHandler()(
    new Request(url, {
      method,
      headers,
      body: method === "POST" ? JSON.stringify(input) : undefined,
    }),
  );
}

async function create(input: object) {
  const response = await call("tancrmCreateContact", input);
  const body: unknown = await response.json();
  expect(response.status, JSON.stringify(body)).toBe(200);
  return entry.parse(body).result;
}

it("creates a private lead and returns only contact fields to a permitted reader", async () => {
  const saved = await create({ name: " Sam Example ", email: " Sam@EXAMPLE.test " });
  expect(saved).toMatchObject({ ...lead, status: "lead", revision: 1 });
  const read = await call("tancrmGetContact", { id: saved.id }, "reader");
  expect(read.status).toBe(200);
  expect(read.headers.get("cache-control")).toContain("no-store");
  expect(await read.json()).toEqual({ result: saved });
  const storage = await getStorage();
  expect(await storage.getDocument(collection, saved.id)).toMatchObject({ published: false });
  expect(await storage.listPending()).toEqual([]);
  expect(await storage.listAudit()).toContainEqual(
    expect.objectContaining({ docId: saved.id, actor: "writer" }),
  );
  const article = await call("get", { collection: "article", id: "welcome" }, "visitor", "GET");
  expect(await article.text()).toContain("Welcome");
});

it("does not expose a lead through generic CMS reads, writes or publication", async () => {
  const saved = await create({ name: "Hidden", email: "hidden@example.test" });
  const id = saved.id;
  for (const user of ["visitor", "editor", "writer"]) {
    const read = await call("get", { collection, id }, user, "GET");
    expect(await read.json()).toEqual({ result: null });
    const listed = await call("list", { collection }, user, "GET");
    expect(await listed.json()).toMatchObject({ result: { items: [], total: 0 } });
    const write = await call(
      "save",
      { collection, id, doc: { name: "Published", published: true }, publish: true },
      user,
    );
    expect([401, 403]).toContain(write.status);
  }
  for (const change of [{ published: true }, { publishAt: "2030-01-01T00:00:00Z" }]) {
    await expect(commitDocument(collection, id, { ...lead, ...change })).rejects.toThrow(
      /must remain private/,
    );
  }
  expect(await (await call("tancrmGetContact", { id })).json()).toEqual({ result: saved });
});

it("rejects invalid and overposted fields and denies callers without a grant", async () => {
  const person = { name: "Private", email: "private@example.test" };
  const saved = await create(person);
  for (const patch of [
    { email: "broken" },
    { name: " " },
    { status: "superuser" },
    { published: true },
    { actor: "writer" },
    { id: saved.id },
  ]) {
    expect((await call("tancrmCreateContact", { ...person, ...patch })).status).toBe(400);
  }
  for (const user of ["visitor", "editor"]) {
    const result = await call("tancrmGetContact", { id: saved.id }, user);
    expect([401, 403]).toContain(result.status);
    expect(await result.text()).not.toContain(person.email);
  }
  for (const user of ["visitor", "reader", "editor"]) {
    const result = await call("tancrmCreateContact", person, user);
    expect([401, 403]).toContain(result.status);
  }
  expect((await call("tancrmGetContact", { id: crypto.randomUUID() })).status).toBe(404);
  expect(await (await getStorage()).listPending()).toEqual([]);
});

it("gives one winner to overlapping creates and never overwrites that contact", async () => {
  const first = { name: "Initial", email: "person@example.test" };
  const second = { name: "Different", email: " PERSON@example.test " };
  const responses = await Promise.all(
    [first, second].map((input) => call("tancrmCreateContact", input)),
  );
  expect(responses.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
  const winner = responses.findIndex((r) => r.status === 200);
  const saved = entry.parse(await responses[winner].json()).result;
  expect(saved.name).toBe([first, second][winner].name);
  expect((await call("tancrmCreateContact", second)).status).toBe(409);
  const storage = await getStorage();
  const matches = await storage.queryDocuments({
    collections: [collection],
    where: [{ field: "email", value: first.email }],
  });
  expect(matches.total).toBe(1);
  expect(await (await call("tancrmGetContact", { id: saved.id })).json()).toEqual({
    result: saved,
  });
});

it("fails closed on non-atomic storage, missing auth and overlapping contact webhooks", async () => {
  const storage = await getStorage();
  const config = getCmsConfig();
  const input = { name: "Config check", email: "config@example.test" };
  const delivery = vi.fn(async () => new Response("ok"));
  const originalMode = Object.getOwnPropertyDescriptor(storage, "transactionMode");
  if (!originalMode) {
    throw new Error("Fixture needs an explicit transaction mode.");
  }
  try {
    Object.defineProperty(storage, "transactionMode", { value: "batch", configurable: true });
    expect((await call("tancrmCreateContact", input)).status).toBe(501);
  } finally {
    Object.defineProperty(storage, "transactionMode", originalMode);
  }
  const { webhooks, auth } = config;
  try {
    vi.stubGlobal("fetch", delivery);
    config.auth = undefined;
    expect((await call("tancrmCreateContact", input)).status).toBe(403);
    config.auth = auth;
    config.webhooks = [{ url: "https://hooks.example.test", events: ["document.created"] }];
    expect((await call("tancrmCreateContact", input)).status).toBe(501);
    expect(delivery).not.toHaveBeenCalled();
    config.webhooks = [
      { url: "https://hooks.example.test", events: ["document.created"], collections: ["article"] },
    ];
    expect(await create(input)).toMatchObject(input);
  } finally {
    config.auth = auth;
    config.webhooks = webhooks;
    vi.unstubAllGlobals();
  }
});

it("matches email or name before paging and filters status without exposing more fields", async () => {
  const leads = [
    await create({ name: "Matching first", email: "first@example.test" }),
    await create({ name: "Another", email: "matching@example.test" }),
  ];
  await create({ name: "Matching customer", email: "third@example.test", status: "customer" });
  const ordered = leads.sort((a, b) => a.id.localeCompare(b.id));
  const query = { query: " MaTcHinG ", status: "lead", limit: 1 };
  for (const offset of [0, 1, 2]) {
    const page = await call("tancrmSearchContacts", { ...query, offset }, "reader");
    expect(page.status).toBe(200);
    expect(await page.json()).toEqual({
      result: { items: ordered.slice(offset, offset + 1), hasMore: offset === 0 },
    });
  }
  for (const query of ["%", "_"]) {
    const result = await call("tancrmSearchContacts", { query });
    expect(await result.json()).toEqual({ result: { items: [], hasMore: false } });
  }
});
it("bounds searches and refuses unauthorized discovery", async () => {
  for (const user of ["visitor", "editor"]) {
    const response = await call("tancrmSearchContacts", {}, user);
    expect([401, 403]).toContain(response.status);
    expect(await response.text()).not.toContain("@example.test");
  }
  for (const bad of [
    { limit: 0 },
    { limit: 101 },
    { offset: -1 },
    { offset: 1.5 },
    { query: "x".repeat(161) },
    { status: "invalid" },
  ]) {
    expect((await call("tancrmSearchContacts", bad)).status).toBe(400);
  }
  expect((await call("tancrmSearchContacts", {}, "writer", "GET")).status).toBe(405);
});

it("updates the intended identity and rejects stale, colliding and unauthorized edits", async () => {
  const person = await create({ name: "To update", email: "initial@example.test" });
  const other = await create({ name: "Someone else", email: "other@example.test" });
  const input = {
    ...person,
    name: "Converted",
    email: " Converted@example.test ",
    status: "customer",
  };
  const response = await call("tancrmUpdateContact", input);
  expect(response.status).toBe(200);
  const edited = entry.parse(await response.json()).result;
  expect(edited).toEqual({
    ...input,
    email: "converted@example.test",
    revision: person.revision + 1,
  });
  expect((await call("tancrmUpdateContact", person)).status).toBe(409);
  expect(
    (await call("tancrmUpdateContact", { ...edited, email: other.email.toUpperCase() })).status,
  ).toBe(409);
  expect((await call("tancrmUpdateContact", { ...edited, id: crypto.randomUUID() })).status).toBe(
    404,
  );
  for (const user of ["reader", "editor", "visitor"]) {
    expect([401, 403]).toContain(
      (await call("tancrmUpdateContact", { ...edited, name: "Changed" }, user)).status,
    );
  }
  expect((await call("tancrmUpdateContact", { ...edited, revision: 0 })).status).toBe(400);
  for (const record of [edited, other]) {
    expect(await (await call("tancrmGetContact", { id: record.id }, "reader")).json()).toEqual({
      result: record,
    });
  }
  expect(
    await (await call("tancrmSearchContacts", { status: "customer", query: "converted" })).json(),
  ).toEqual({ result: { items: [edited], hasMore: false } });
});

it("allows just one update per observed revision", async () => {
  const person = await create({ name: "Concurrent", email: "concurrent@example.test" });
  const updates = await Promise.all(
    ["One", "Two"].map((name) => call("tancrmUpdateContact", { ...person, name })),
  );
  expect(updates.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
  const winner = updates.findIndex((r) => r.status === 200);
  const saved = entry.parse(await updates[winner].json()).result;
  expect(saved.name).toBe(["One", "Two"][winner]);
  expect(await (await call("tancrmGetContact", { id: person.id })).json()).toEqual({
    result: saved,
  });
});

it("requires a staff session, matching collection scope and CMS permissions even for a granted ID", async () => {
  const saved = await create({ name: "Guarded", email: "guarded@example.test" });
  for (const actor of ["key", "agent", "limited"]) {
    for (const [op, input] of [
      ["tancrmGetContact", { id: saved.id }],
      ["tancrmSearchContacts", {}],
      ["tancrmUpdateContact", { ...saved, name: "Forbidden" }],
      ["tancrmCreateContact", lead],
    ] as const) {
      const response = await call(op, input, actor);
      expect(response.status).toBe(403);
      expect(await response.text()).not.toContain(saved.email);
    }
  }
  expect((await call("tancrmUpdateContact", saved, "viewer")).status).toBe(403);
  expect(
    (await call("tancrmUpdateContact", saved, "writer", "POST", "https://elsewhere.example.test"))
      .status,
  ).toBe(403);
  expect(await (await call("tancrmGetContact", { id: saved.id })).json()).toEqual({
    result: saved,
  });
});

async function contactState(id: string) {
  const storage = await getStorage();
  return {
    records: await storage.queryDocuments({
      collections: [collection],
      includeDeleted: true,
      sort: { field: "id", dir: "asc" },
      limit: 1000,
    }),
    history: await storage.listRevisions(collection, id),
    audit: await storage.listAudit(),
    pending: await storage.listPending(),
  };
}

async function expectForbidden(op: string, input: object) {
  const response = await call(op, input, "staff");
  expect(response.status).toBe(403);
  expect(await response.json()).toEqual({
    error: { code: "FORBIDDEN", message: "CRM staff access required." },
  });
}

const permissions = [
  { label: "neither", actions: [], allowed: [] },
  { label: "write only", actions: ["write"], allowed: [] },
  { label: "read only", actions: ["read"], allowed: ["Get", "Search"] },
  { label: "both", actions: ["read", "write"], allowed: ["Create", "Get", "Search", "Update"] },
] as const;

for (const { label, actions, allowed } of permissions) {
  it.each(["Create", "Get", "Search", "Update"] as const)(
    label + " grants: %s",
    async (operation) => {
      grants.clear();
      for (const action of actions) {
        grants.add(action);
      }
      const email = crypto.randomUUID() + "@example.test";
      const person = await create({ name: "Original", email });
      const other = crypto.randomUUID() + "@example.test";
      const requests = {
        Create: [
          { name: "New", email: other },
          { name: "Existing", email },
        ],
        Get: [{ id: person.id }, { id: crypto.randomUUID() }],
        Search: [{ query: email }, { query: other }],
        Update: [
          { ...person, name: "Edited" },
          { ...person, id: crypto.randomUUID() },
          { ...person, revision: person.revision + 1 },
        ],
      };
      const operationName =
        "tancrm" + operation + (operation === "Search" ? "Contacts" : "Contact");
      if (!allowed.some((action) => action === operation)) {
        const before = await contactState(person.id);
        for (const input of requests[operation]) {
          await expectForbidden(operationName, input);
        }
        expect(await contactState(person.id)).toEqual(before);
        return;
      }
      const response = await call(operationName, requests[operation][0], "staff");
      expect(response.status).toBe(200);
      const body: unknown = await response.json();
      if (operation === "Search") {
        expect(body).toEqual({ result: { items: [person], hasMore: false } });
      } else if (operation === "Get") {
        expect(body).toEqual({ result: person });
      } else {
        const saved = entry.parse(body).result;
        if (operation === "Create") {
          expect(saved).toMatchObject({ name: "New", email: other, revision: 1, status: "lead" });
          expect(saved.id).not.toBe(person.id);
        } else {
          expect(saved).toEqual({ ...person, name: "Edited", revision: person.revision + 1 });
        }
        expect(await (await getStorage()).listAudit()).toContainEqual(
          expect.objectContaining({ docId: saved.id, actor: "staff" }),
        );
      }
    },
  );
}

it.each(["read", "write"] as const)(
  "honors %s revocation on the next staff request",
  async (action) => {
    grants.clear();
    grants.add("read").add("write");
    const seed = { name: "Revocation", email: action + "-revoked@example.test" };
    const response = await call("tancrmCreateContact", seed, "staff");
    expect(response.status).toBe(200);
    const person = entry.parse(await response.json()).result;
    const before = await contactState(person.id);
    grants.delete(action);
    await expectForbidden("tancrmUpdateContact", { ...person, name: "Changed" });
    await expectForbidden("tancrmCreateContact", seed);
    for (const [op, input] of [
      ["tancrmGetContact", { id: person.id }],
      ["tancrmSearchContacts", { query: person.email }],
    ] as const) {
      if (action === "read") {
        await expectForbidden(op, input);
      } else {
        expect((await call(op, input, "staff")).status).toBe(200);
      }
    }
    expect(await contactState(person.id)).toEqual(before);
  },
);

async function emailFixtures() {
  const domain = crypto.randomUUID() + ".example.test";
  const a = await create({ name: "Original owner", email: "old@" + domain });
  const b = await create({ name: "Another person", email: "other@" + domain });
  return { a, b, next: "new@" + domain };
}

async function expectOnlyOwner(person: z.infer<typeof contact>) {
  const read = await call("tancrmGetContact", { id: person.id }, "reader");
  expect(await read.json()).toEqual({ result: person });
  const search = await call("tancrmSearchContacts", { query: person.email }, "reader");
  expect(await search.json()).toEqual({ result: { items: [person], hasMore: false } });
}

it.each(["create", "update"] as const)(
  "allows immediate reuse by %s while keeping revisions and audit on their original IDs",
  async (operation) => {
    const { a, b, next } = await emailFixtures();
    const storage = await getStorage();
    const original = await storage.listRevisions(collection, a.id);
    const originalAudit = (await storage.listAudit()).filter((row) => row.docId === a.id);
    expect(original).toHaveLength(1);
    expect(originalAudit).toHaveLength(1);
    const changed = await call("tancrmUpdateContact", { ...a, email: next });
    expect(changed.status).toBe(200);
    const current = entry.parse(await changed.json()).result;
    expect(current).toEqual({ ...a, email: next, revision: a.revision + 1 });

    grants.clear();
    grants.add("read").add("write");
    const transfer =
      operation === "create"
        ? await call("tancrmCreateContact", { name: "New person", email: a.email }, "staff")
        : await call("tancrmUpdateContact", { ...b, email: a.email }, "staff");
    expect(transfer.status).toBe(200);
    const other = entry.parse(await transfer.json()).result;
    expect(other.email).toBe(a.email);
    expect(other.id).not.toBe(a.id);
    if (operation === "update") {
      expect(other).toEqual({ ...b, email: a.email, revision: b.revision + 1 });
    } else {
      expect(other.id).not.toBe(b.id);
      expect(other.revision).toBe(1);
      await expectOnlyOwner(b);
    }
    await expectOnlyOwner(current);
    await expectOnlyOwner(other);
    expect((await call("tancrmCreateContact", { name: "Duplicate", email: a.email })).status).toBe(
      409,
    );

    const ownerHistory = await storage.listRevisions(collection, a.id);
    expect(ownerHistory).toHaveLength(2);
    expect(ownerHistory).toContainEqual(original[0]);
    expect(ownerHistory).toContainEqual(
      expect.objectContaining({
        docId: a.id,
        actor: "writer",
        doc: expect.objectContaining({ email: next }),
      }),
    );
    const otherHistory = await storage.listRevisions(collection, other.id);
    expect(otherHistory).toHaveLength(other.revision);
    expect(otherHistory.map((row) => row.doc.name)).not.toContain(a.name);
    const audit = await storage.listAudit();
    const ownerAudit = audit.filter((row) => row.docId === a.id);
    expect(ownerAudit).toHaveLength(2);
    expect(ownerAudit).toContainEqual(originalAudit[0]);
    const otherAudit = audit.filter((row) => row.docId === other.id);
    expect(otherAudit).toHaveLength(other.revision);
    expect(otherAudit[0]).toMatchObject({ actor: "staff" });
    expect(otherAudit).not.toContainEqual(originalAudit[0]);
  },
);

it.each(["invalid", "occupied", "stale"] as const)(
  "reserves the old address after a rejected edit (%s)",
  async (reason) => {
    const { a, b, next } = await emailFixtures();
    const before = await contactState(a.id);
    const patch = {
      invalid: { name: " " },
      occupied: { email: b.email },
      stale: { revision: a.revision + 1 },
    }[reason];
    const result = await call("tancrmUpdateContact", { ...a, email: next, ...patch });
    expect(result.status).toBe(reason === "invalid" ? 400 : 409);
    expect((await call("tancrmCreateContact", { name: "Duplicate", email: a.email })).status).toBe(
      409,
    );
    expect(await contactState(a.id)).toEqual(before);
    await expectOnlyOwner(a);
    await expectOnlyOwner(b);
  },
);

it("keeps the original address and history when a tentative update rolls back", async () => {
  const { a, b, next } = await emailFixtures();
  const storage = await getStorage();
  const before = await contactState(a.id);
  const transact = storage.transaction.bind(storage);
  // Abort after the real CMS save, while the outer Postgres transaction is still open.
  let observedTentativeChange = false;
  const transaction = vi.spyOn(storage, "transaction").mockImplementationOnce((fn) =>
    transact(async (tx) => {
      await fn(tx);
      const row = await tx.getDocument(collection, a.id);
      observedTentativeChange = row?.doc.email === next && row.doc._revision === a.revision + 1;
      throw new CmsError("Simulated transaction abort.", "CONFLICT");
    }),
  );
  try {
    const response = await call("tancrmUpdateContact", { ...a, email: next });
    expect(response.status).toBe(409);
    expect(observedTentativeChange).toBe(true);
  } finally {
    transaction.mockRestore();
  }
  expect(await contactState(a.id)).toEqual(before);
  expect((await call("tancrmCreateContact", { name: "Duplicate", email: a.email })).status).toBe(
    409,
  );
  await expectOnlyOwner(a);
  await expectOnlyOwner(b);
  await expectOnlyOwner(await create({ name: "Unreserved", email: next }));
});

it("reserves the address after case and surrounding whitespace normalization", async () => {
  const { a } = await emailFixtures();
  const result = await call("tancrmUpdateContact", {
    ...a,
    email: "  " + a.email.toUpperCase() + " ",
  });
  expect(result.status).toBe(200);
  const current = entry.parse(await result.json()).result;
  expect(current).toMatchObject({ id: a.id, email: a.email });
  expect((await call("tancrmCreateContact", { name: "Duplicate", email: a.email })).status).toBe(
    409,
  );
  await expectOnlyOwner(current);
});

it("keeps a trashed contact hidden and its address reserved", async () => {
  const { a, b } = await emailFixtures();
  expect(await deleteDocument(collection, a.id, { actor: "host" })).toBe(true);
  expect((await call("tancrmGetContact", { id: a.id })).status).toBe(404);
  const search = await call("tancrmSearchContacts", { query: a.email });
  expect(await search.json()).toEqual({ result: { items: [], hasMore: false } });
  const before = await contactState(a.id);
  expect((await call("tancrmCreateContact", { name: "Duplicate", email: a.email })).status).toBe(
    409,
  );
  expect((await call("tancrmUpdateContact", { ...b, email: a.email })).status).toBe(409);
  expect(await contactState(a.id)).toEqual(before);
  await expectOnlyOwner(b);
});

it("grants a released address to exactly one concurrent claimant", async () => {
  const { a, b, next } = await emailFixtures();
  const changed = await call("tancrmUpdateContact", { ...a, email: next });
  expect(changed.status).toBe(200);
  const current = entry.parse(await changed.json()).result;
  const claims = await Promise.all([
    call("tancrmUpdateContact", { ...b, email: a.email }),
    call("tancrmCreateContact", { name: "Third person", email: " " + a.email.toUpperCase() + " " }),
  ]);
  expect(claims.map((response) => response.status).sort((left, right) => left - right)).toEqual([
    200, 409,
  ]);
  const winner = claims[0].ok ? claims[0] : claims[1];
  const owner = entry.parse(await winner.json()).result;
  expect(owner.id).not.toBe(a.id);
  expect(owner.email).toBe(a.email);
  if (claims[0].ok) {
    expect(owner.id).toBe(b.id);
  } else {
    await expectOnlyOwner(b);
  }
  await expectOnlyOwner(current);
  await expectOnlyOwner(owner);
});

it("denies both saves with CMS write alone even when both CRM grants are current", async () => {
  const saved = await create({ name: "Guard", email: "guard@example.test" });
  const before = await contactState(saved.id);
  for (const [operation, input] of [
    ["tancrmCreateContact", { name: "New", email: "new-guard@example.test" }],
    ["tancrmCreateContact", { name: "Duplicate", email: saved.email }],
    ["tancrmUpdateContact", { ...saved, name: "Changed" }],
    ["tancrmUpdateContact", { ...saved, revision: 99 }],
  ] as const) {
    const response = await call(operation, input, "submitter");
    expect.soft(response.status).toBe(403);
    expect.soft(await response.json()).toEqual({
      error: { code: "FORBIDDEN", message: "CRM staff access required." },
    });
  }
  expect(await contactState(saved.id)).toEqual(before);
});

it("returns only current contact access for an in-scope reader", async () => {
  const access = "tancrmContactAccess";
  for (const [user, canWrite] of [
    ["writer", true],
    ["reader", false],
    ["viewer", false],
  ] as const) {
    const response = await call(access, {}, user);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ result: { canWrite } });
  }
  grants.clear();
  await expectForbidden(access, {});
  grants.add("write");
  await expectForbidden(access, {});
  grants.add("read");
  expect(await (await call(access, {}, "staff")).json()).toEqual({ result: { canWrite: true } });
  grants.delete("write");
  expect(await (await call(access, {}, "staff")).json()).toEqual({ result: { canWrite: false } });
  grants.clear();
  await expectForbidden(access, {});
});

it("rejects invalid contact access requests before returning capabilities", async () => {
  const access = "tancrmContactAccess";
  for (const actor of ["visitor", "submitter", "agent", "key", "limited", "editor"]) {
    const denied = await call(access, {}, actor);
    expect([401, 403]).toContain(denied.status);
    expect(await denied.text()).not.toContain("canWrite");
  }
  expect((await call(access, { canWrite: true })).status).toBe(400);
  expect((await call(access, {}, "writer", "GET")).status).toBe(405);
  expect((await call(access, {}, "writer", "POST", "https://elsewhere.example.test")).status).toBe(
    403,
  );
});

it("distinguishes contact conflicts only for authorized writers", async () => {
  const a = await create({ name: "First", email: "first-conflict@example.test" });
  const b = await create({ name: "Second", email: "second-conflict@example.test" });
  expect((await call("tancrmUpdateContact", { ...a, name: "Winner" })).status).toBe(200);
  const before = await contactState(a.id);
  for (const [operation, input, reason] of [
    [
      "tancrmCreateContact",
      { name: "New", email: " FIRST-conflict@EXAMPLE.test " },
      "EMAIL_IN_USE",
    ],
    ["tancrmUpdateContact", { ...b, email: a.email }, "EMAIL_IN_USE"],
    ["tancrmUpdateContact", { ...a, email: b.email }, "STALE_REVISION"],
  ] as const) {
    const response = await call(operation, input);
    expect(response.status).toBe(409);
    const body: unknown = await response.json();
    expect.soft(body).toMatchObject({ error: { code: "CONFLICT", details: { reason } } });
    const serialized = JSON.stringify(body);
    for (const value of [a.email, b.email, a.id, b.id, "Winner"]) {
      expect(serialized).not.toContain(value);
    }
    const denied = await call(operation, input, "reader");
    expect(denied.status).toBe(403);
    expect(await denied.json()).toEqual({
      error: { code: "FORBIDDEN", message: "CRM staff access required." },
    });
  }
  expect(await contactState(a.id)).toEqual(before);
});

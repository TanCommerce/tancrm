import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCmsApiHandler } from "@tanstack/cms-api/http";
import { defineCms } from "@tanstack/cms-core";
import { defineCmsDefinition } from "@tanstack/cms-core/definition";
import { closeStore } from "@tanstack/cms-core/server";
import { createPgliteStorage } from "@tanstack/cms-store-postgres/pglite";
import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { tancrmDefinition } from "../src/definition.ts";
import { tancrm } from "../src/index.ts";

let dataDir: string;
const origin = "https://host.example.test";
const field = {
  key: "customer_code",
  label: "Customer code",
  type: "text",
  visibility: "visible",
  state: "active",
  position: 0,
};
beforeAll(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "tancrm-fields-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir,
    storage: createPgliteStorage,
    roles: {
      cms00: [],
      cms01: ["content.write"],
      cms10: ["content.read"],
      cms11: ["content.read", "content.write"],
    },
    auth: {
      getUser: ({ request }) => {
        const id = request?.headers.get("x-test-staff");
        if (id === "writer") {
          return { id, role: "admin" };
        }
        const m = id?.match(/^matrix-([01])([01])-([01])([01])$/);
        return m && id ? { id, role: "cms" + m[1] + m[2] } : null;
      },
    },
    plugins: [
      tancrm({
        resolveSiteId: () => "site-a",
        authorize: ({ userId, action }) => {
          if (userId === "writer") {
            return true;
          }
          const m = userId.match(/^matrix-([01])([01])-([01])([01])$/);
          return m?.[action === "read" ? 3 : 4] === "1";
        },
      }),
    ],
  });
});
afterAll(async () => {
  await closeStore();
  if (dataDir) {
    await rm(dataDir, { recursive: true, force: true });
  }
});
async function call(name: string, input: object, user = "writer") {
  const response = await createCmsApiHandler()(
    new Request(new URL("/api/cms/v1/ops/" + name, origin), {
      method: "POST",
      headers: { origin, "content-type": "application/json", "x-test-staff": user },
      body: JSON.stringify(input),
    }),
  );
  return { status: response.status, body: (await response.json()) as Record<string, unknown> };
}
const get = (objectType: string, user?: string) =>
  call("tancrmGetCustomFieldSettings", { objectType }, user);
const save = (objectType: string, revision: number, fields: Array<object>, user?: string) =>
  call("tancrmUpdateCustomFieldSettings", { objectType, revision, fields }, user);

it("isolates family settings, validates revisions and preserves other families", async () => {
  expect(await get("contact")).toMatchObject({
    status: 200,
    body: { result: { objectType: "contact", fields: [], revision: 0 } },
  });
  expect((await save("contact", 0, [field])).status).toBe(200);
  expect((await save("company", 0, [{ ...field, label: "Company code" }])).status).toBe(200);
  expect((await save("contact", 0, [])).status).toBe(409);
  expect(await get("company")).toMatchObject({
    status: 200,
    body: { result: { fields: [{ label: "Company code" }], revision: 1 } },
  });
  expect((await save("contact", 1, [{ ...field, key: "email" }])).status).toBe(400);
  expect((await save("contact", 1, [{ ...field, type: "select", options: [] }])).status).toBe(400);
  expect(await get("contact")).toMatchObject({
    status: 200,
    body: { result: { fields: [field], revision: 1 } },
  });
});

it("requires both current read grants and both write grants for mutations", async () => {
  for (const cr of [0, 1]) {
    for (const cw of [0, 1]) {
      for (const rr of [0, 1]) {
        for (const rw of [0, 1]) {
          const user = `matrix-${cr}${cw}-${rr}${rw}`;
          const read = await get("contact", user);
          expect(read.status === 200).toBe(Boolean(cr && rr));
          const write = await save("transaction", 0, [], user);
          expect(write.status === 200).toBe(Boolean(cr && cw && rr && rw));
          if (!cr || !rr) {
            expect(JSON.stringify(read.body)).not.toContain("customer_code");
          }
          if (!cr || !cw || !rr || !rw) {
            expect(JSON.stringify(write.body)).not.toContain("customer_code");
          }
        }
      }
    }
  }
});

it("retains retired keys and counters across configuration changes", async () => {
  const auto = {
    ...field,
    key: "serial",
    type: "autonumber",
    autoNumber: { prefix: "C-", nextNumber: 10, suffix: "" },
  };
  expect((await save("invoice", 0, [auto])).status).toBe(200);
  expect(
    (await save("invoice", 1, [{ ...auto, autoNumber: { ...auto.autoNumber, nextNumber: 9 } }]))
      .status,
  ).toBe(400);
  expect((await save("invoice", 1, [])).status).toBe(200);
  expect(await get("invoice")).toMatchObject({
    body: { result: { revision: 2, fields: [{ ...auto, state: "retired" }] } },
  });
  expect((await save("invoice", 2, [auto])).status).toBe(200);
  expect(
    (await save("invoice", 3, [{ ...auto, autoNumber: { ...auto.autoNumber, nextNumber: 11 } }]))
      .status,
  ).toBe(200);
});

it("rejects duplicate keys and the 129th active field atomically", async () => {
  const fields = Array.from({ length: 128 }, (_, position) => ({
    ...field,
    key: "field" + position,
    position,
  }));
  expect((await save("quote", 0, fields)).status).toBe(200);
  expect(
    (await save("quote", 1, [...fields, { ...field, key: "extra", position: 0 }])).status,
  ).toBe(400);
  expect((await save("quote", 1, [field, field])).status).toBe(400);
  expect(await get("quote")).toMatchObject({ body: { result: { revision: 1, fields } } });
});

it("supports settings for every reference family independently", async () => {
  for (const family of ["contact", "company", "address", "quote", "invoice", "transaction"]) {
    const current = await get(family);
    const result = current.body.result as { revision: number };
    const next = { ...field, key: "family_code", label: family + " code" };
    expect((await save(family, result.revision, [next])).status).toBe(200);
    const reopened = (await get(family)).body.result as {
      objectType: string;
      fields: Array<{ state: string }>;
    };
    expect(reopened.objectType).toBe(family);
    expect(reopened.fields.filter((f) => f.state === "active")).toEqual([next]);
  }
});

it("rejects protected keys, duplicate choices and malformed definitions without changing settings", async () => {
  const before = await get("address");
  const revision = (before.body.result as { revision: number }).revision;
  for (const bad of [
    { ...field, key: "status" },
    { ...field, key: "siteid" },
    { ...field, type: "radio", options: ["one", "one"] },
    { ...field, type: "autonumber", autoNumber: { prefix: "!", nextNumber: 1, suffix: "" } },
    { ...field, label: "é".repeat(61) },
  ]) {
    expect((await save("address", revision, [bad])).status).toBe(400);
  }
  expect(await get("address")).toEqual(before);
});

it("keeps an auto-number identity from being reset by changing its type", async () => {
  const serial = {
    ...field,
    key: "sequence",
    type: "autonumber",
    autoNumber: { prefix: "S-", nextNumber: 12, suffix: "" },
  };
  const current = (await get("transaction")).body.result as {
    revision: number;
    fields: Array<{ state: string }>;
  };
  const revision = current.revision;
  expect((await save("transaction", revision, [serial])).status).toBe(200);
  expect((await save("transaction", revision + 1, [{ ...field, key: "sequence" }])).status).toBe(
    400,
  );
  expect(await get("transaction")).toMatchObject({ body: { result: { revision: revision + 1 } } });
});

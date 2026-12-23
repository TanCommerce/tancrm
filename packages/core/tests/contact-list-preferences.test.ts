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

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tancrm-list-prefs-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    roles: {
      reader: ["content.read"],
      writer: ["content.read", "content.write"],
      noRead: ["content.write"],
      none: [],
    },
    auth: {
      getUser: ({ request }) => {
        const id = request.headers.get("x-user");
        if (!id) {
          return null;
        }
        const matrix = id.match(/^matrix-([01])([01])-([01])([01])$/);
        if (matrix) {
          return {
            id,
            role:
              matrix[1] === "1"
                ? matrix[2] === "1"
                  ? "writer"
                  : "reader"
                : matrix[2] === "1"
                  ? "noRead"
                  : "none",
          };
        }
        return { id, role: id === "reader" ? "reader" : "writer" };
      },
    },
    plugins: [
      tancrm({
        authorize: ({ userId, action }) => {
          const matrix = userId.match(/^matrix-([01])([01])-([01])([01])$/);
          return matrix ? matrix[action === "read" ? 3 : 4] === "1" : true;
        },
        resolveSiteId: ({ request }) => request?.headers.get("x-site") ?? "site-a",
      }),
    ],
  });
});
afterAll(async () => {
  await closeStore();
  if (dir) {
    await rm(dir, { recursive: true, force: true });
  }
});
async function call(op: string, input: object, user = "writer", site = "site-a") {
  const origin = "https://host.example.test";
  const response = await createCmsApiHandler()(
    new Request(origin + "/api/cms/v1/ops/tancrm" + op, {
      method: "POST",
      headers: { origin, "content-type": "application/json", "x-user": user, "x-site": site },
      body: JSON.stringify(input),
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as {
      result: {
        id: string;
        revision: number;
        columns: Array<string>;
        sort: { field: string; dir: string };
        items: Array<{ id: string; name: string }>;
      };
    },
  };
}
it("persists private preferences by staff and site with revision checks", async () => {
  const initial = await call("GetContactListPreferences", {});
  expect(initial.body.result).toMatchObject({
    revision: 0,
    columns: ["name", "email", "status"],
    sort: { field: "id", dir: "asc" },
  });
  const input = { revision: 0, columns: ["name", "status"], sort: { field: "name", dir: "desc" } };
  const saved = await call("UpdateContactListPreferences", input);
  expect(saved.status).toBe(200);
  expect(saved.body.result).toMatchObject({ ...input, revision: 1 });
  expect((await call("GetContactListPreferences", {}, "other")).body.result.revision).toBe(0);
  expect(
    (await call("GetContactListPreferences", {}, "writer", "site-b")).body.result.revision,
  ).toBe(0);
  expect((await call("UpdateContactListPreferences", input)).status).toBe(409);
  const concurrent = await Promise.all(
    [1, 2].map(() => call("UpdateContactListPreferences", { ...input, revision: 1 })),
  );
  expect(concurrent.map((r) => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
});
it("rejects hidden fields and requires all current grants to write", async () => {
  const input = { revision: 0, columns: ["name"], sort: { field: "name", dir: "asc" } };
  for (const cr of [0, 1]) {
    for (const cw of [0, 1]) {
      for (const rr of [0, 1]) {
        for (const rw of [0, 1]) {
          if (cr && cw && rr && rw) {
            continue;
          }
          expect(
            (await call("UpdateContactListPreferences", input, `matrix-${cr}${cw}-${rr}${rw}`))
              .status,
          ).toBe(403);
        }
      }
    }
  }
  for (const invalid of [
    { columns: ["name", "ownerId"] },
    { columns: ["email"] },
    { columns: ["name", "name"] },
    { sort: { field: "ownerId", dir: "asc" } },
    { sort: { field: "name", dir: "sideways" } },
  ]) {
    expect(
      (await call("UpdateContactListPreferences", { ...input, ...invalid }, "other")).status,
    ).toBe(400);
  }
});
it("sorts matching contacts before stable pagination", async () => {
  for (const name of ["List Beta", "List Alpha", "List Gamma", "List Alpha"]) {
    await call("CreateContact", { name, email: crypto.randomUUID() + "@example.test" });
  }
  const search = { query: "List ", limit: 2, sort: { field: "name", dir: "desc" } };
  const first = await call("SearchContacts", { ...search, offset: 0 });
  const second = await call("SearchContacts", { ...search, offset: 2 });
  expect([...first.body.result.items, ...second.body.result.items].map((r) => r.name)).toEqual([
    "List Gamma",
    "List Beta",
    "List Alpha",
    "List Alpha",
  ]);
  expect((await call("SearchContacts", { ...search, offset: 2 })).body.result.items).toEqual(
    second.body.result.items,
  );
  expect((await call("SearchContacts", { sort: { field: "ownerId", dir: "asc" } })).status).toBe(
    400,
  );
});

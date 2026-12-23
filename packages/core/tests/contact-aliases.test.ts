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
const origin = "https://host.example.test";
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tancrm-aliases-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    roles: {
      reader: ["content.read"],
      writer: ["content.read", "content.write"],
      noRead: ["content.write"],
    },
    auth: {
      getUser: ({ request }) => {
        const id = request.headers.get("x-user");
        if (id === "writer") {
          return { id, role: "admin" };
        }
        const m = id?.match(/^matrix-([01])([01])-([01])([01])$/);
        return m && id
          ? { id, role: m[1] === "1" ? (m[2] === "1" ? "writer" : "reader") : "noRead" }
          : null;
      },
    },
    plugins: [
      tancrm({
        authorize: ({ userId, action }) =>
          userId === "writer" ||
          userId.match(/^matrix-([01])([01])-([01])([01])$/)?.[action === "read" ? 3 : 4] === "1",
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
async function call(op: string, data: object, user = "writer", site = "site-a") {
  const response = await createCmsApiHandler()(
    new Request(origin + "/api/cms/v1/ops/tancrm" + op, {
      method: "POST",
      headers: { origin, "content-type": "application/json", "x-user": user, "x-site": site },
      body: JSON.stringify(data),
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as {
      result: {
        id: string;
        revision: number;
        aliases?: Array<string>;
        items?: Array<{ id: string }>;
      };
    },
  };
}

it("normalizes aliases, preserves omitted aliases and removes them explicitly", async () => {
  const created = await call("CreateContact", {
    name: "Alias owner",
    email: "owner@example.test",
    aliases: [" ALT@EXAMPLE.TEST ", "other@example.test"],
  });
  expect(created.status).toBe(200);
  const owner = created.body.result;
  expect(owner.aliases).toEqual(["alt@example.test", "other@example.test"]);
  const found = await call("SearchContacts", { query: "alt@example.test" });
  expect(found.body.result.items?.map((item) => item.id)).toEqual([owner.id]);
  const renamed = await call("UpdateContact", {
    id: owner.id,
    revision: owner.revision,
    name: "Renamed",
    status: "lead",
    email: "new@example.test",
  });
  expect(renamed.status).toBe(200);
  expect(renamed.body.result.aliases).toEqual(owner.aliases);
  const removed = await call("UpdateContact", {
    id: owner.id,
    revision: renamed.body.result.revision,
    name: "Renamed",
    status: "lead",
    email: "new@example.test",
    aliases: ["other@example.test"],
  });
  expect(removed.status).toBe(200);
  expect((await call("SearchContacts", { query: "alt@example.test" })).body.result.items).toEqual(
    [],
  );
  expect((await call("SearchContacts", { query: "owner@example.test" })).body.result.items).toEqual(
    [],
  );
});

it("rejects malformed and self-referencing aliases without changing the contact", async () => {
  const created = await call("CreateContact", {
    name: "Validation",
    email: "validation@example.test",
  });
  const owner = created.body.result;
  for (const [aliases, status] of [
    [["invalid"], 400],
    [["validation@example.test"], 422],
    [["dup@example.test", "DUP@example.test"], 400],
  ] as const) {
    expect(
      (
        await call("UpdateContact", {
          id: owner.id,
          revision: owner.revision,
          name: "Changed",
          status: "lead",
          email: "validation@example.test",
          aliases,
        })
      ).status,
    ).toBe(status);
  }
  expect((await call("GetContact", { id: owner.id })).body.result.revision).toBe(owner.revision);
});

it("rejects primary and alias collisions without modifying either contact", async () => {
  const a = (
    await call("CreateContact", {
      name: "A",
      email: "a-alias@example.test",
      aliases: ["shared-alias@example.test"],
    })
  ).body.result;
  const b = (await call("CreateContact", { name: "B", email: "b-alias@example.test" })).body.result;
  for (const input of [
    { name: "C", email: "shared-alias@example.test" },
    { name: "C", email: "c-alias@example.test", aliases: ["a-alias@example.test"] },
    { name: "C", email: "c-alias@example.test", aliases: ["shared-alias@example.test"] },
  ]) {
    expect((await call("CreateContact", input)).status).toBe(409);
  }
  expect(
    (
      await call("UpdateContact", {
        id: b.id,
        revision: b.revision,
        name: "B",
        email: "b-alias@example.test",
        status: "lead",
        aliases: ["shared-alias@example.test"],
      })
    ).status,
  ).toBe(409);
  expect((await call("GetContact", { id: a.id })).body.result.aliases).toEqual([
    "shared-alias@example.test",
  ]);
  expect((await call("GetContact", { id: b.id })).body.result.revision).toBe(b.revision);
});

it("requires current grants for alias reads and writes and hides cross-site contacts", async () => {
  const owner = (
    await call("CreateContact", {
      name: "Grant owner",
      email: "grant-alias@example.test",
      aliases: ["private-alias@example.test"],
    })
  ).body.result;
  for (const cr of [0, 1]) {
    for (const cw of [0, 1]) {
      for (const rr of [0, 1]) {
        for (const rw of [0, 1]) {
          const user = `matrix-${cr}${cw}-${rr}${rw}`;
          const read = await call("GetContact", { id: owner.id }, user);
          expect(read.status).toBe(cr && rr ? 200 : 403);
          const update = await call(
            "UpdateContact",
            {
              id: owner.id,
              revision: owner.revision,
              name: "Grant owner",
              email: "grant-alias@example.test",
              status: "lead",
              aliases: ["private-alias@example.test"],
            },
            user,
          );
          if (cr && cw && rr && rw) {
            expect(update.status).toBe(200);
          } else {
            expect(update.status).toBe(403);
            expect(JSON.stringify(update.body)).not.toContain("private-alias");
          }
        }
      }
    }
  }
  expect((await call("GetContact", { id: owner.id }, "writer", "site-b")).status).toBe(404);
});

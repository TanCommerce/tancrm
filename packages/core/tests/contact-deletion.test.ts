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
  dir = await mkdtemp(join(tmpdir(), "tancrm-deletion-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    roles: {
      none: [],
      write: ["content.write"],
      read: ["content.read"],
      both: ["content.read", "content.write"],
    },
    auth: {
      getUser: ({ request }) => {
        const id = request.headers.get("x-user");
        if (id === "writer") {
          return { id, role: "admin" };
        }
        const m = id?.match(/^matrix-([01])([01])-([01])([01])$/);
        if (!m || !id) {
          return null;
        }
        return {
          id,
          role: m[1] === "1" ? (m[2] === "1" ? "both" : "read") : m[2] === "1" ? "write" : "none",
        };
      },
    },
    plugins: [
      tancrm({
        resolveSiteId: ({ request }) => request?.headers.get("x-site") ?? "site-a",
        authorize: ({ userId, action }) =>
          userId === "writer" ||
          userId.match(/^matrix-([01])([01])-([01])([01])$/)?.[action === "read" ? 3 : 4] === "1",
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
    body: (await response.json()) as { result: { id: string; revision: number; name?: string } },
  };
}

it("requires both current read and write grants before checking a contact", async () => {
  const created = await call("CreateContact", {
    name: "Protected",
    email: "protected-delete@example.test",
  });
  const { id, revision } = created.body.result;
  for (const cr of [0, 1]) {
    for (const cw of [0, 1]) {
      for (const rr of [0, 1]) {
        for (const rw of [0, 1]) {
          if (cr && cw && rr && rw) {
            continue;
          }
          const denied = await call(
            "DeleteContact",
            { id, revision },
            `matrix-${cr}${cw}-${rr}${rw}`,
          );
          expect(denied.status).toBe(403);
          expect(JSON.stringify(denied.body)).not.toContain("protected-delete@example.test");
        }
      }
    }
  }
  expect((await call("GetContact", { id })).status).toBe(200);
});

it("rejects stale and cross-site deletion without changing the contact", async () => {
  const created = await call("CreateContact", {
    name: "Current",
    email: "stale-delete@example.test",
  });
  const { id, revision } = created.body.result;
  expect((await call("DeleteContact", { id, revision: revision + 1 })).status).toBe(409);
  expect((await call("DeleteContact", { id, revision }, "writer", "site-b")).status).toBe(404);
  expect((await call("GetContact", { id })).body.result).toMatchObject({
    id,
    revision,
    name: "Current",
  });
});

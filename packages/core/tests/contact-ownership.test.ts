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
  dir = await mkdtemp(join(tmpdir(), "tancrm-owners-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    roles: {
      reader: ["content.read"],
      noRead: ["content.write"],
      both: ["content.read", "content.write"],
      none: [],
    },
    auth: {
      getUser: ({ request }) => {
        const id = request.headers.get("x-user");
        const matrix = id?.match(/^matrix-([01])([01])-([01])([01])$/);
        if (matrix && id) {
          return {
            id,
            role:
              matrix[1] === "1"
                ? matrix[2] === "1"
                  ? "both"
                  : "reader"
                : matrix[2] === "1"
                  ? "noRead"
                  : "none",
          };
        }
        return id
          ? { id, role: id === "reader" ? "reader" : id === "no-read" ? "noRead" : "admin" }
          : null;
      },
    },
    plugins: [
      tancrm({
        authorize: ({ userId, action }) => {
          const matrix = userId.match(/^matrix-([01])([01])-([01])([01])$/);
          return matrix ? matrix[action === "read" ? 3 : 4] === "1" : userId !== "denied";
        },
        resolveSiteId: ({ request }) => request?.headers.get("x-site") ?? "site-a",
        resolveContactOwnerId: ({ siteId, ownerRef }) => {
          if (ownerRef === "failure") {
            throw new Error("secret resolver error");
          }
          return siteId === "site-a" && ["staff-a", "staff-b"].includes(ownerRef)
            ? "host:" + ownerRef
            : undefined;
        },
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
  const origin = "https://host.example.test";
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
        ownerId?: string;
        ownerAssignedBy?: string;
        aliases?: Array<string>;
      };
    },
  };
}
it("assigns, reassigns and clears ownership while preserving it on other edits", async () => {
  const contact = (await call("CreateContact", { name: "Owner", email: "owner@example.test" })).body
    .result;
  const assigned = await call("SetContactOwner", {
    id: contact.id,
    revision: contact.revision,
    ownerRef: "staff-a",
  });
  expect(assigned.status).toBe(200);
  expect(assigned.body.result).toMatchObject({
    ownerId: "host:staff-a",
    ownerAssignedBy: "writer",
  });
  const edited = await call("UpdateContact", {
    id: contact.id,
    revision: assigned.body.result.revision,
    name: "Edited",
    email: "owner@example.test",
    status: "lead",
  });
  expect(edited.body.result.ownerId).toBe("host:staff-a");
  const reassigned = await call("SetContactOwner", {
    id: contact.id,
    revision: edited.body.result.revision,
    ownerRef: "staff-b",
  });
  expect(reassigned.body.result.ownerId).toBe("host:staff-b");
  const cleared = await call("SetContactOwner", {
    id: contact.id,
    revision: reassigned.body.result.revision,
    ownerRef: null,
  });
  expect(cleared.status).toBe(200);
  expect(cleared.body.result.ownerId).toBeUndefined();
});
it("denies ineligible targets, resolver failures, missing grants and stale or cross-site edits", async () => {
  const contact = (
    await call("CreateContact", { name: "Protected", email: "protected-owner@example.test" })
  ).body.result;
  const input = { id: contact.id, revision: contact.revision, ownerRef: "staff-a" };
  for (const user of ["reader", "no-read", "denied"]) {
    expect((await call("SetContactOwner", input, user)).status).toBe(403);
  }
  for (const ownerRef of ["outside", "failure"]) {
    const denied = await call("SetContactOwner", { ...input, ownerRef });
    expect(denied.status).toBe(403);
    expect(JSON.stringify(denied.body)).not.toContain("secret");
  }
  expect((await call("SetContactOwner", { ...input, revision: contact.revision + 1 })).status).toBe(
    409,
  );
  expect((await call("SetContactOwner", input, "writer", "site-b")).status).toBe(404);
  expect((await call("GetContact", { id: contact.id })).body.result.revision).toBe(
    contact.revision,
  );
});

it("requires all current grants and permits only one concurrent assignment", async () => {
  const contact = (
    await call("CreateContact", { name: "Matrix", email: "matrix-owner@example.test" })
  ).body.result;
  const input = { id: contact.id, revision: contact.revision, ownerRef: "staff-a" };
  for (const cr of [0, 1]) {
    for (const cw of [0, 1]) {
      for (const rr of [0, 1]) {
        for (const rw of [0, 1]) {
          if (cr && cw && rr && rw) {
            continue;
          }
          const denied = await call("SetContactOwner", input, `matrix-${cr}${cw}-${rr}${rw}`);
          expect(denied.status).toBe(403);
          expect(JSON.stringify(denied.body)).not.toContain("matrix-owner@example.test");
        }
      }
    }
  }
  const results = await Promise.all([
    call("SetContactOwner", input),
    call("SetContactOwner", { ...input, ownerRef: "staff-b" }),
  ]);
  expect(results.map((result) => result.status).sort((a, b) => a - b)).toEqual([200, 409]);
  const saved = (await call("GetContact", { id: contact.id })).body.result;
  expect(saved.revision).toBe(contact.revision + 1);
  expect(saved.ownerId).toBe(results.find((result) => result.status === 200)?.body.result.ownerId);
});

it("preserves aliases and ownership across assignment and ordinary edits", async () => {
  const created = await call("CreateContact", {
    name: "Alias owner",
    email: "alias-owner@example.test",
    aliases: ["alternate-owner@example.test"],
  });
  expect(created.status).toBe(200);
  const contact = created.body.result;
  const assigned = await call("SetContactOwner", {
    id: contact.id,
    revision: contact.revision,
    ownerRef: "staff-a",
  });
  expect(assigned.body.result.aliases).toEqual(["alternate-owner@example.test"]);
  const updated = await call("UpdateContact", {
    id: contact.id,
    revision: assigned.body.result.revision,
    name: "Updated owner",
    email: "alias-owner@example.test",
    status: "lead",
    aliases: ["new-alternate@example.test"],
  });
  expect(updated.body.result).toMatchObject({
    ownerId: "host:staff-a",
    aliases: ["new-alternate@example.test"],
  });
});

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
import { saveContact } from "../src/contacts.ts";
import { tancrm } from "../src/index.ts";

let dir: string;
const options = {
  allowEmailFreeContacts: false,
  authorize: ({ userId }: { userId: string }) => userId === "writer",
  resolveSiteId: ({ request }: { request?: Request }) => request?.headers.get("x-site") ?? "site-a",
};
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tancrm-email-free-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    auth: {
      getUser: ({ request }) =>
        request.headers.get("x-user")
          ? { id: request.headers.get("x-user")!, role: "admin" }
          : null,
    },
    plugins: [tancrm(options)],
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
      result: { id: string; revision: number; email: string; name: string };
    },
  };
}
it("requires opt-in and keeps blank addresses distinct through edits and policy changes", async () => {
  expect((await call("CreateContact", { name: "Disabled", email: "" })).status).not.toBe(200);
  options.allowEmailFreeContacts = true;
  try {
    const first = await call("CreateContact", { name: "First", email: "" });
    const second = await call("CreateContact", { name: "Second" });
    expect(first.status).toBe(200);
    expect(second.status).toBe(200);
    expect(first.body.result.id).not.toBe(second.body.result.id);
    const withEmail = await call("UpdateContact", {
      email: "first@example.test",
      status: "lead",
      id: first.body.result.id,
      revision: first.body.result.revision,
      name: "First",
    });
    expect(withEmail.status).toBe(200);
    const cleared = await call("UpdateContact", {
      id: first.body.result.id,
      revision: withEmail.body.result.revision,
      name: "First",
      email: "",
      status: "lead",
    });
    expect(cleared.status).toBe(200);
    options.allowEmailFreeContacts = false;
    const edited = await call("UpdateContact", {
      id: second.body.result.id,
      revision: second.body.result.revision,
      name: "Second edited",
      email: "",
      status: "lead",
    });
    expect(edited.status).toBe(200);
    expect((await call("GetContact", { id: first.body.result.id })).body.result.name).toBe("First");
  } finally {
    options.allowEmailFreeContacts = false;
  }
});
it("blocks nonblank collisions, invalid aliases, unauthorized and stale writes", async () => {
  options.allowEmailFreeContacts = true;
  try {
    const created = await call("CreateContact", {
      name: "Alias",
      email: "",
      aliases: ["reserved@example.test"],
    });
    expect(created.status).toBe(200);
    const { id, revision } = created.body.result;
    expect(
      (await call("CreateContact", { name: "Collision", email: "reserved@example.test" })).status,
    ).toBe(409);
    expect((await call("CreateContact", { name: "Bad", email: "", aliases: [""] })).status).toBe(
      400,
    );
    const edit = { id, revision, name: "Changed", email: "", status: "lead" };
    expect((await call("UpdateContact", edit, "other")).status).toBe(403);
    expect((await call("UpdateContact", { ...edit, revision: revision + 1 })).status).toBe(409);
    expect((await call("UpdateContact", edit, "writer", "site-b")).status).toBe(404);
    expect((await call("GetContact", { id })).body.result.revision).toBe(revision);
  } finally {
    options.allowEmailFreeContacts = false;
  }
});

it("requires a site binding before clearing a legacy contact email", async () => {
  options.allowEmailFreeContacts = true;
  try {
    const legacy = await saveContact(
      { name: "Legacy", email: "legacy-no-site@example.test", status: "lead" },
      "fixture",
    );
    expect(
      (
        await call("UpdateContact", {
          id: legacy.id,
          revision: legacy.revision,
          name: "Legacy",
          email: "",
          status: "lead",
        })
      ).status,
    ).toBe(404);
  } finally {
    options.allowEmailFreeContacts = false;
  }
});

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
  dir = await mkdtemp(join(tmpdir(), "tancrm-status-settings-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    roles: { reader: ["content.read"], writer: ["content.read", "content.write"] },
    auth: {
      getUser: ({ request }) => ({
        id: request.headers.get("x-actor") ?? "staff",
        role: request.headers.get("x-reader") ? "reader" : "writer",
      }),
    },
    plugins: [
      tancrm({
        authorize: () => true,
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
async function call(op: string, input: object, site = "site-a", reader = false, actor = "staff") {
  const origin = "https://host.example.test";
  const response = await createCmsApiHandler()(
    new Request(origin + "/api/cms/v1/ops/tancrm" + op, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        "x-site": site,
        "x-actor": actor,
        ...(reader ? { "x-reader": "1" } : null),
      },
      body: JSON.stringify(input),
    }),
  );
  return {
    status: response.status,
    body: (await response.json()) as {
      result: {
        revision: number;
        defaultStatus: string;
        statuses: Array<{ key: string; label: string; active: boolean }>;
        id: string;
        name: string;
        status: string;
      };
    },
  };
}
it("applies site status defaults and preserves retired values on existing contacts", async () => {
  const initial = await call("GetStatusSettings", {});
  expect(initial.status).toBe(200);
  expect(initial.body.result.defaultStatus).toBe("lead");
  const statuses = [
    ...initial.body.result.statuses,
    { key: "qualified", label: "Qualified", active: true },
  ];
  const changed = await call("UpdateStatusSettings", {
    revision: 0,
    statuses,
    defaultStatus: "qualified",
  });
  expect(changed.status).toBe(200);
  const created = await call("CreateContact", {
    name: "Qualified person",
    email: "qualified@example.test",
  });
  expect(created.body.result.status).toBe("qualified");
  const retired = statuses.map((s) =>
    s.key === "qualified" ? { ...s, label: "Former qualified", active: false } : s,
  );
  expect(
    (
      await call("UpdateStatusSettings", {
        revision: changed.body.result.revision,
        statuses: retired,
        defaultStatus: "lead",
      })
    ).status,
  ).toBe(200);
  expect((await call("GetContact", { id: created.body.result.id })).body.result.status).toBe(
    "qualified",
  );
  expect(
    (
      await call("UpdateContact", {
        id: created.body.result.id,
        revision: created.body.result.revision,
        name: "Renamed",
        email: "qualified@example.test",
        status: "qualified",
      })
    ).status,
  ).toBe(200);
  expect(
    (
      await call("CreateContact", {
        name: "New",
        email: "new-qualified@example.test",
        status: "qualified",
      })
    ).status,
  ).not.toBe(200);
  expect((await call("GetStatusSettings", {}, "site-b")).body.result.defaultStatus).toBe("lead");
});
it("rejects stale, unauthorized and inconsistent settings", async () => {
  const current = (await call("GetStatusSettings", {})).body.result;
  const input = {
    revision: current.revision,
    statuses: current.statuses,
    defaultStatus: current.defaultStatus,
  };
  expect((await call("UpdateStatusSettings", input, "site-a", true)).status).toBe(403);
  expect((await call("UpdateStatusSettings", { ...input, revision: 0 })).status).toBe(409);
  expect(
    (
      await call("UpdateStatusSettings", {
        ...input,
        statuses: [...input.statuses, input.statuses[0]],
      })
    ).status,
  ).not.toBe(200);
  expect(
    (
      await call("UpdateStatusSettings", {
        ...input,
        statuses: input.statuses.map((s) =>
          s.key === input.defaultStatus ? { ...s, active: false } : s,
        ),
      })
    ).status,
  ).not.toBe(200);
});
it("applies site display defaults without replacing personal preferences", async () => {
  const current = (await call("GetStatusSettings", {})).body.result;
  const personal = await call("UpdateContactListPreferences", {
    revision: 0,
    columns: ["name", "email"],
    sort: { field: "email", dir: "asc" },
  });
  expect(personal.status).toBe(200);
  const changed = await call("UpdateStatusSettings", {
    revision: current.revision,
    statuses: current.statuses,
    defaultStatus: current.defaultStatus,
    display: { columns: ["name", "status"], sort: { field: "name", dir: "desc" } },
  });
  expect(changed.status).toBe(200);
  expect((await call("GetContactListPreferences", {})).body.result).toMatchObject({
    columns: ["name", "email"],
    sort: { field: "email", dir: "asc" },
    revision: 1,
  });
  expect(
    (await call("GetContactListPreferences", {}, "site-a", false, "new-staff")).body.result,
  ).toMatchObject({
    columns: ["name", "status"],
    sort: { field: "name", dir: "desc" },
    revision: 0,
  });
});

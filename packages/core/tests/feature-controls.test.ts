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
  dir = await mkdtemp(join(tmpdir(), "tancrm-feature-controls-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    roles: { reader: ["content.read"], writer: ["content.read", "content.write"] },
    auth: {
      getUser: ({ request }) => {
        const id = request.headers.get("x-user");
        return id ? { id, role: id === "reader" ? "reader" : "writer" } : null;
      },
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
async function call(op: string, input: object, site = "site-a", user = "writer") {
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
        revision: number;
        features: Array<{ key: string; available: boolean; enabled: boolean }>;
        id: string;
      };
    },
  };
}
it("lists the approved feature keys and rejects unknown or unauthorized changes", async () => {
  const initial = await call("GetFeatureControls", {});
  expect(initial.status).toBe(200);
  expect(initial.body.result.revision).toBe(0);
  expect(initial.body.result.features).toHaveLength(14);
  expect(initial.body.result.features.find((f) => f.key === "b2bmode")).toMatchObject({
    available: true,
    enabled: true,
  });
  expect(initial.body.result.features.find((f) => f.key === "givewp")).toMatchObject({
    available: true,
    enabled: false,
  });
  expect(
    (await call("UpdateFeatureControls", { key: "unknown-feature", enabled: true, revision: 0 }))
      .status,
  ).not.toBe(200);
  expect(
    (
      await call(
        "UpdateFeatureControls",
        { key: "b2bmode", enabled: false, revision: 0 },
        "site-a",
        "reader",
      )
    ).status,
  ).toBe(403);
});
it("disables company operations independently and restores existing records on re-enable", async () => {
  const company = await call("CreateCompany", { name: "Feature company" });
  expect(company.status).toBe(200);
  const off = await call("UpdateFeatureControls", { key: "b2bmode", enabled: false, revision: 0 });
  expect(off.status).toBe(200);
  expect((await call("GetCompany", { id: company.body.result.id })).status).toBe(403);
  expect((await call("CreateCompany", { name: "Blocked" })).status).toBe(403);
  expect((await call("GetCustomFieldSettings", { objectType: "company" })).status).toBe(403);
  expect((await call("GetCustomFieldSettings", { objectType: "contact" })).status).toBe(200);
  expect((await call("CompanyAccess", {})).status).toBe(403);
  expect((await call("GetFeatureControls", {}, "site-b")).body.result.revision).toBe(0);
  expect(
    (await call("UpdateFeatureControls", { key: "b2bmode", enabled: true, revision: 0 })).status,
  ).toBe(409);
  const on = await call("UpdateFeatureControls", {
    key: "b2bmode",
    enabled: true,
    revision: off.body.result.revision,
  });
  expect(on.status).toBe(200);
  expect((await call("GetCompany", { id: company.body.result.id })).status).toBe(200);
});
it("prevents a merge from moving company links while the feature is disabled", async () => {
  const primary = await call("CreateContact", {
    name: "Feature primary",
    email: "feature-primary@example.test",
  });
  const source = await call("CreateContact", {
    name: "Feature source",
    email: "feature-source@example.test",
  });
  const company = await call("CreateCompany", { name: "Linked feature company" });
  expect(
    (
      await call("AssociateCompany", {
        contactId: source.body.result.id,
        companyId: company.body.result.id,
      })
    ).status,
  ).toBe(200);
  const settings = await call("GetFeatureControls", {});
  const off = await call("UpdateFeatureControls", {
    key: "b2bmode",
    enabled: false,
    revision: settings.body.result.revision,
  });
  try {
    expect(
      (
        await call("PreviewContactMerge", {
          primaryId: primary.body.result.id,
          secondaryId: source.body.result.id,
        })
      ).status,
    ).toBe(403);
  } finally {
    expect(
      (
        await call("UpdateFeatureControls", {
          key: "b2bmode",
          enabled: true,
          revision: off.body.result.revision,
        })
      ).status,
    ).toBe(200);
  }
  expect(
    (
      await call("PreviewContactMerge", {
        primaryId: primary.body.result.id,
        secondaryId: source.body.result.id,
      })
    ).status,
  ).toBe(200);
});

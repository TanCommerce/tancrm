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
import { evaluateEnvironment } from "../src/environment-checks.ts";
import { tancrm } from "../src/index.ts";

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tancrm-checks-"));
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    blockTypes: [],
    dataDir: dir,
    storage: createPgliteStorage,
    roles: { reader: ["content.read"], noRead: ["content.write"] },
    auth: {
      getUser: ({ request }) => {
        const id = request.headers.get("x-user");
        if (!id) {
          return null;
        }
        return { id, role: id === "reader" ? "reader" : id === "no-read" ? "noRead" : "admin" };
      },
    },
    webhooks: [
      {
        url: "https://secret.example.test/token",
        secret: "secret-value",
        collections: ["tancrm_contact"],
      },
    ],
    plugins: [
      tancrm({ authorize: ({ userId }) => userId !== "denied", resolveSiteId: () => "site-a" }),
    ],
  });
});
afterAll(async () => {
  await closeStore();
  if (dir) {
    await rm(dir, { recursive: true, force: true });
  }
});

async function check(user: string) {
  const response = await createCmsApiHandler()(
    new Request("https://host.example.test/api/cms/v1/ops/tancrmCheckEnvironment", {
      method: "POST",
      headers: {
        origin: "https://host.example.test",
        "content-type": "application/json",
        "x-user": user,
      },
      body: "{}",
    }),
  );
  return { status: response.status, body: await response.json() };
}
it("requires current CMS and CRM read access and reports unsafe webhooks without secrets", async () => {
  for (const user of ["denied", "no-read"]) {
    expect((await check(user)).status).toBe(403);
  }
  const result = await check("reader");
  expect(result.status).toBe(200);
  expect(JSON.stringify(result.body)).not.toMatch(/secret|https:|site-a/);
  expect(
    result.body.result.checks.map((c: { id: string; state: string }) => [c.id, c.state]),
  ).toEqual([
    ["authentication", "ready"],
    ["site", "ready"],
    ["storage", "ready"],
    ["webhooks", "action-required"],
  ]);
});
it("returns fixed remedies when storage discovery fails and never leaks errors", async () => {
  const checks = await evaluateEnvironment({
    authentication: false,
    site: false,
    webhooks: [],
    collections: ["tancrm_contact"],
    storage: async () => {
      throw new Error("postgres://password@private");
    },
  });
  expect(checks.map((c: { state: string }) => c.state)).toEqual(
    Array(4)
      .fill("action-required")
      .map((s, i) => (i === 3 ? "ready" : s)),
  );
  expect(JSON.stringify(checks)).not.toMatch(/password|private/);
});
it("distinguishes read-only and non-atomic storage and ignores unrelated webhooks", async () => {
  for (const storage of [
    { name: "postgres", transactionMode: "atomic", readOnly: true },
    { name: "sqlite", transactionMode: "atomic", readOnly: false },
    { name: "postgres", transactionMode: "none", readOnly: false },
  ]) {
    const checks = await evaluateEnvironment({
      authentication: true,
      site: true,
      collections: ["tancrm_contact"],
      webhooks: [{ collections: ["article"] }],
      storage: async () => storage,
    });
    expect(checks.map((c: { state: string }) => c.state)).toEqual([
      "ready",
      "ready",
      "action-required",
      "ready",
    ]);
  }
});

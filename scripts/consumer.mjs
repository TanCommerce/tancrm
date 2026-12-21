import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { resolve } from "node:path";

const check = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (
      specifier === "@tanstack/cms-core" ||
      specifier === "@tanstack/cms-core/server" ||
      specifier.startsWith("@tanstack/cms-store-")
    ) {
      throw new Error("Server dependency in the definition import: " + specifier);
    }
    return nextResolve(specifier, context);
  },
});
const { tancrmDefinition } = await import("tancrm/definition");
check.deregister();
await import("tancrm/server");
const { tancrm } = await import("tancrm");
const { defineCmsDefinition } = await import("@tanstack/cms-core/definition");
const { defineCms } = await import("@tanstack/cms-core");
const { closeStore } = await import("@tanstack/cms-core/server");
const { createPgliteStorage } = await import("@tanstack/cms-store-postgres/pglite");
const { createCmsApiHandler } = await import("@tanstack/cms-api/http");

function start() {
  defineCms(defineCmsDefinition({ collections: [], plugins: [tancrmDefinition] }), {
    dataDir: resolve(".data"),
    storage: createPgliteStorage,
    blockTypes: [],
    auth: { getUser: () => ({ id: "local-test", role: "admin" }) },
    plugins: [tancrm({ authorize: ({ userId }) => userId === "local-test" })],
  });
}
async function post(name, input) {
  const origin = "https://consumer.example.test";
  const response = await createCmsApiHandler()(
    new Request(origin + "/api/cms/v1/ops/" + name, {
      method: "POST",
      headers: { origin, "content-type": "application/json" },
      body: JSON.stringify(input),
    }),
  );
  assert.equal(response.status, 200);
  return (await response.json()).result;
}
try {
  start();
  assert.deepEqual(await post("tancrmContactAccess", {}), { canWrite: true });
  const saved = await post("tancrmCreateContact", {
    name: "Test Contact",
    email: "consumer@example.test",
  });
  assert.equal(saved.status, "lead");
  await closeStore();
  start();
  assert.deepEqual(await post("tancrmGetContact", { id: saved.id }), saved);
} finally {
  await closeStore();
}

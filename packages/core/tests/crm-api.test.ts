import { afterAll, beforeAll, expect, it } from "vite-plus/test";
import { handleCrmApiRequest } from "../src/crm-api.ts";
import { updateFeatureControls } from "../src/feature-controls.ts";
import { setupIncomingFixture } from "./fixtures/incoming.ts";

let fixture: Awaited<ReturnType<typeof setupIncomingFixture>>;
beforeAll(async () => {
  fixture = await setupIncomingFixture();
});
afterAll(async () => {
  await fixture?.cleanup();
});
it("enforces API feature, grants, site scope and create replay", async () => {
  let active = true;
  const host = {
    basePath: "/crm",
    siteId: "api-site",
    verifyKey: async () => ({
      keyId: "key-1",
      siteId: "api-site",
      scopes: ["contacts:read", "contacts:write"],
    }),
    isKeyActive: async () => active,
  };
  const request = (path: string, method = "GET", body?: object, key = "create-1") =>
    new Request("https://example.test/crm" + path, {
      method,
      headers: {
        authorization: "Bearer test",
        "content-type": "application/json",
        "idempotency-key": key,
      },
      ...(body ? { body: JSON.stringify(body) } : null),
    });
  expect((await handleCrmApiRequest(request("/v1/contacts/search", "POST", {}), host)).status).toBe(
    404,
  );
  await updateFeatureControls("api-site", "staff", { key: "api", enabled: true, revision: 0 });
  const body = { name: "API Client", email: "api@example.test" };
  const created = await handleCrmApiRequest(request("/v1/contacts", "POST", body), host);
  expect(created.status).toBe(201);
  const first = (await created.json()) as { data: { id: string } };
  const replay = await handleCrmApiRequest(request("/v1/contacts", "POST", body), host);
  expect(((await replay.json()) as { data: { id: string } }).data.id).toBe(first.data.id);
  expect(
    (await handleCrmApiRequest(request("/v1/contacts", "POST", { ...body, name: "Changed" }), host))
      .status,
  ).toBe(409);
  expect((await handleCrmApiRequest(request("/v1/contacts/" + first.data.id), host)).status).toBe(
    200,
  );
  const readonly = {
    ...host,
    verifyKey: async () => ({ keyId: "reader", siteId: "api-site", scopes: ["contacts:read"] }),
  };
  expect((await handleCrmApiRequest(request("/v1/contacts", "POST", body), readonly)).status).toBe(
    403,
  );
  const foreign = {
    ...host,
    verifyKey: async () => ({ keyId: "key-2", siteId: "other", scopes: ["contacts:read"] }),
  };
  expect(
    (await handleCrmApiRequest(request("/v1/contacts/" + first.data.id), foreign)).status,
  ).toBe(403);
  expect(
    (await handleCrmApiRequest(request("/v1/contacts/" + first.data.id, "DELETE"), host)).status,
  ).toBe(405);
  let checks = 0;
  const revokedDuringWrite = { ...host, isKeyActive: async () => ++checks === 1 };
  const second = { name: "Rollback Client", email: "api-rollback@example.test" };
  expect(
    (
      await handleCrmApiRequest(
        request("/v1/contacts", "POST", second, "rollback-1"),
        revokedDuringWrite,
      )
    ).status,
  ).toBe(403);
  expect(
    (await handleCrmApiRequest(request("/v1/contacts", "POST", second, "rollback-1"), host)).status,
  ).toBe(201);
  active = false;
  expect((await handleCrmApiRequest(request("/v1/contacts/" + first.data.id), host)).status).toBe(
    403,
  );
});

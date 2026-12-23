import assert from "node:assert/strict";

// Exercise search and the authenticated versioned API from the installed package.
export async function verifyPackedApi({ post, server }) {
  const environment = await post("tancrmCheckEnvironment", {});
  assert.deepEqual(
    environment.checks.map(({ id, state }) => [id, state]),
    [
      ["authentication", "ready"],
      ["site", "ready"],
      ["storage", "ready"],
      ["webhooks", "ready"],
    ],
  );
  const firstNoEmail = await post("tancrmCreateContact", { name: "Packed no email A", email: "" });
  const secondNoEmail = await post("tancrmCreateContact", { name: "Packed no email B", email: "" });
  assert.notEqual(firstNoEmail.id, secondNoEmail.id);
  assert.equal((await post("tancrmGetContact", { id: firstNoEmail.id })).email, "");
  const prefix = "Packed API search";
  for (const [i, status] of ["lead", "customer", "lead", "customer"].entries()) {
    await post("tancrmCreateContact", {
      name: prefix,
      email: `packed-api-search-${i}@consumer.example.test`,
      status,
    });
  }
  const search = { query: prefix, status: "lead", sort: { field: "name", dir: "asc" } };
  const all = await post("tancrmSearchContacts", { ...search, limit: 10 });
  assert.equal(all.items.length, 2);
  assert.ok(all.items.every((item) => item.status === "lead"));
  const pages = [];
  for (const offset of [0, 1]) {
    const page = await post("tancrmSearchContacts", { ...search, offset, limit: 1 });
    pages.push(...page.items);
    assert.equal(page.hasMore, offset === 0);
  }
  assert.deepEqual(
    pages.map((item) => item.id),
    all.items.map((item) => item.id),
  );
  const features = await post("tancrmGetFeatureControls", {});
  const host = {
    basePath: "/crm",
    siteId: "consumer-site",
    verifyKey: (request) =>
      request.headers.get("authorization") === "Bearer fixture"
        ? {
            keyId: "fixture-key",
            siteId: "consumer-site",
            scopes: ["contacts:read", "contacts:write"],
          }
        : undefined,
    isKeyActive: () => true,
  };
  const call = (path, method = "GET", body, overrides = {}, key = "fixture-create") =>
    server.handleCrmApiRequest(
      new Request("https://consumer.example.test/crm/v1/contacts" + path, {
        method,
        headers: {
          authorization: "Bearer fixture",
          "content-type": "application/json",
          "idempotency-key": key,
        },
        ...(body === undefined ? null : { body: JSON.stringify(body) }),
      }),
      { ...host, ...overrides },
    );
  assert.equal((await call("/search", "POST", search)).status, 404);
  await post("tancrmUpdateFeatureControls", {
    key: "api",
    enabled: true,
    revision: features.revision,
  });
  const body = { name: "API created", email: "api-created@consumer.example.test" };
  const created = await call("", "POST", body);
  assert.equal(created.status, 201);
  const result = await created.json();
  assert.equal(result.version, "v1");
  const id = result.data.id;
  const replay = await call("", "POST", body);
  assert.equal((await replay.json()).data.id, id);
  assert.equal((await call("", "POST", { ...body, name: "Changed" })).status, 409);
  const read = await call("/" + id);
  assert.equal((await read.json()).data.id, id);
  const apiSearch = await call("/search", "POST", { ...search, limit: 10 });
  assert.deepEqual(
    (await apiSearch.json()).data.items.map((item) => item.id),
    all.items.map((item) => item.id),
  );
  const readonly = {
    verifyKey: () => ({ keyId: "reader", siteId: "consumer-site", scopes: ["contacts:read"] }),
  };
  assert.equal((await call("", "POST", body, readonly)).status, 403);
  assert.equal((await call("/" + id, "GET", undefined, { siteId: "other-site" })).status, 403);
  assert.equal((await call("/" + id, "DELETE")).status, 405);
  assert.equal((await call("/" + id, "GET", undefined, { isKeyActive: () => false })).status, 403);
  let checks = 0;
  const revoked = { isKeyActive: () => ++checks === 1 };
  const second = { name: "Rollback API", email: "api-rollback@consumer.example.test" };
  assert.equal((await call("", "POST", second, revoked, "rollback-key")).status, 403);
  assert.equal((await call("", "POST", second, {}, "rollback-key")).status, 201);
}

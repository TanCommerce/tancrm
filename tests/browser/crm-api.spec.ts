import { expect, test } from "@playwright/test";
import { origin, signIn } from "./fixture.ts";

test("versioned API checks feature, grants and idempotency on the host", async ({ context }) => {
  await signIn(context, "writer");
  const op = async (name: string, data: object) =>
    context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, { headers: { origin }, data });
  const controls = async () => (await (await op("GetFeatureControls", {})).json()).result;
  const before = await controls();
  const enabled = await op("UpdateFeatureControls", {
    key: "api",
    enabled: true,
    revision: before.revision,
  });
  expect(enabled.status()).toBe(200);
  const token = crypto.randomUUID();
  const headers = (key: string) => ({
    authorization: "Bearer " + process.env.TANCRM_TEST_SESSION + "." + key,
    "idempotency-key": token,
  });
  try {
    const url = origin + "/api/crm/v1/contacts";
    const data = { name: "API " + token, email: token + "@example.test" };
    const created = await context.request.post(url, { headers: headers("writer"), data });
    expect(created.status()).toBe(201);
    const id = (await created.json()).data.id;
    expect((await context.request.post(url, { headers: headers("writer"), data })).status()).toBe(
      200,
    );
    expect(
      (await context.request.get(url + "/" + id, { headers: headers("reader") })).status(),
    ).toBe(200);
    expect((await context.request.post(url, { headers: headers("reader"), data })).status()).toBe(
      403,
    );
    expect(
      (await context.request.get(url + "/" + id, { headers: headers("revoked") })).status(),
    ).toBe(403);
  } finally {
    const current = await controls();
    await op("UpdateFeatureControls", { key: "api", enabled: false, revision: current.revision });
  }
});

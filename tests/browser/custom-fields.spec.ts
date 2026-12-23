import { expect, test } from "@playwright/test";
import { checkPrivacy, origin, signIn } from "./fixture.ts";

test("staff can configure, reopen and retire a field by keyboard", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  await page.goto("/staff/custom-fields");
  await page.getByRole("button", { name: "Add field" }).press("Enter");
  await page
    .getByRole("group", { name: "New field" })
    .getByLabel("Label", { exact: true })
    .fill("Reference " + info.project.name);
  await page.getByRole("button", { name: "Save field settings" }).press("Enter");
  await expect(page.getByRole("status")).toHaveText("Settings saved.");
  await page.getByRole("button", { name: "Reload settings" }).press("Enter");
  const field = page.getByRole("group", { name: "Reference " + info.project.name });
  await expect(field).toBeVisible();
  await field.getByRole("button", { name: "Retire" }).press("Enter");
  await page.getByRole("button", { name: "Save field settings" }).press("Enter");
  await expect(page.getByRole("status")).toHaveText("Settings saved.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});

test("readers cannot edit and denied sessions see no field settings", async ({ page, context }) => {
  await signIn(context, "reader");
  await page.goto("/staff/custom-fields");
  await expect(page.getByRole("heading", { name: "CRM custom fields" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Save field settings" })).toHaveCount(0);
  await signIn(context, "submitter");
  await page.reload();
  await expect(page.getByRole("alert")).toHaveText("CRM access required.");
  await expect(page.getByRole("group")).toHaveCount(0);
});

const seeded: Array<{ family: string; keys: Array<string> }> = [];
test.afterEach(async ({ context }) => {
  for (const { family, keys } of seeded.splice(0)) {
    const get = await context.request.post(
      origin + "/api/cms/v1/ops/tancrmGetCustomFieldSettings",
      { data: { objectType: family }, headers: { origin } },
    );
    const current = (
      (await get.json()) as {
        result: { revision: number; fields: Array<{ key: string; state: string }> };
      }
    ).result;
    const save = await context.request.post(
      origin + "/api/cms/v1/ops/tancrmUpdateCustomFieldSettings",
      {
        data: {
          objectType: family,
          revision: current.revision,
          fields: current.fields.map((f) =>
            keys.includes(f.key) ? { ...f, state: "retired" } : f,
          ),
        },
        headers: { origin },
      },
    );
    expect(save.status()).toBe(200);
  }
});

test("edits visible contact and address fields with private readback", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const label = "Contact code " + token;
  const addressLabel = "Address code " + token;
  const hiddenLabel = "Hidden code " + token;
  for (const [family, definitions] of [
    [
      "contact",
      [
        { key: "code_" + token, label, visibility: "visible" },
        { key: "hidden_" + token, label: hiddenLabel, visibility: "hidden" },
      ],
    ],
    ["address", [{ key: "addr_" + token, label: addressLabel, visibility: "visible" }]],
  ] as const) {
    const get = await context.request.post(
      origin + "/api/cms/v1/ops/tancrmGetCustomFieldSettings",
      { data: { objectType: family }, headers: { origin } },
    );
    const current = (
      (await get.json()) as { result: { revision: number; fields: Array<{ position: number }> } }
    ).result;
    const start = Math.max(-1, ...current.fields.map((f) => f.position)) + 1;
    const save = await context.request.post(
      origin + "/api/cms/v1/ops/tancrmUpdateCustomFieldSettings",
      {
        data: {
          objectType: family,
          revision: current.revision,
          fields: [
            ...current.fields,
            ...definitions.map((f, i) => ({
              ...f,
              type: "text",
              state: "active",
              position: start + i,
            })),
          ],
        },
        headers: { origin },
      },
    );
    expect(save.status()).toBe(200);
    seeded.push({ family, keys: definitions.map((f) => f.key) });
  }
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Add contact" }).press("Enter");
  await page.getByLabel("Name", { exact: true }).fill(info.project.name + " Fields " + token);
  await page.getByLabel("Primary email").fill(token + "@example.test");
  await expect(page.getByLabel(label, { exact: true })).toBeVisible();
  await expect(page.getByLabel(hiddenLabel, { exact: true })).toHaveCount(0);
  await page.getByLabel(label, { exact: true }).fill("private code");
  await page.getByLabel(addressLabel + " (primary)", { exact: true }).fill("primary value");
  await page.getByLabel(addressLabel + " (secondary)", { exact: true }).fill("secondary value");
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(
    page.getByRole("heading", { name: info.project.name + " Fields " + token }),
  ).toBeVisible();
  await expect(page.getByText("private code", { exact: true })).toBeVisible();
  await expect(page.getByText("secondary value", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit contact" }).press("Enter");
  await expect(page.getByLabel(label, { exact: true })).toHaveValue("private code");
  await expect(page.getByLabel(addressLabel + " (secondary)", { exact: true })).toHaveValue(
    "secondary value",
  );
  await checkPrivacy(page, ["private code", "primary value", "secondary value", hiddenLabel]);
});

test("saves company fields and clears the editor after read access is denied", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const label = "Company code " + token;
  const get = await context.request.post(origin + "/api/cms/v1/ops/tancrmGetCustomFieldSettings", {
    data: { objectType: "company" },
    headers: { origin },
  });
  const current = (
    (await get.json()) as { result: { revision: number; fields: Array<{ position: number }> } }
  ).result;
  const position = Math.max(-1, ...current.fields.map((f) => f.position)) + 1;
  const saved = await context.request.post(
    origin + "/api/cms/v1/ops/tancrmUpdateCustomFieldSettings",
    {
      data: {
        objectType: "company",
        revision: current.revision,
        fields: [
          ...current.fields,
          {
            key: "company_" + token,
            label,
            type: "select",
            options: ["Gold", "Silver"],
            state: "active",
            visibility: "visible",
            position,
          },
        ],
      },
      headers: { origin },
    },
  );
  expect(saved.status()).toBe(200);
  seeded.push({ family: "company", keys: ["company_" + token] });
  await page.goto("/staff/companies");
  await page.getByRole("button", { name: "Add company" }).press("Enter");
  const name = info.project.name + " Custom company " + token;
  await page.getByLabel("Company name").fill(name);
  await page.getByLabel(label, { exact: true }).selectOption("Gold");
  await page.getByRole("button", { name: "Save company" }).press("Enter");
  await expect(page.getByText("Gold", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit company" }).press("Enter");
  await expect(page.getByLabel(label, { exact: true })).toHaveValue("Gold");
  await page.getByLabel(label, { exact: true }).selectOption("Silver");
  await page.getByRole("button", { name: "Save company" }).press("Enter");
  await expect(page.getByText("Silver", { exact: true })).toBeVisible();
  await page.route("**/ops/tancrmGetCustomFieldValues", (route) =>
    route.fulfill({ status: 403, contentType: "application/json", body: "{}" }),
  );
  await page.getByRole("button", { name: "Edit company" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("permission");
  await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  await expect(page.getByText("Silver", { exact: true })).toHaveCount(0);
  await checkPrivacy(page, [name, label]);
});

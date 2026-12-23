import { expect, test } from "@playwright/test";
import type { BrowserContext } from "@playwright/test";
import { origin, save, signIn } from "./fixture.ts";

async function reset(context: BrowserContext) {
  const endpoint = origin + "/api/cms/v1/ops/tancrm";
  const options = { headers: { origin }, data: {} };
  const current = await context.request.post(endpoint + "GetContactListPreferences", options);
  const { result } = (await current.json()) as { result: { revision: number } };
  const response = await context.request.post(endpoint + "UpdateContactListPreferences", {
    headers: { origin },
    data: {
      revision: result.revision,
      columns: ["name", "email", "status"],
      sort: { field: "id", dir: "asc" },
    },
  });
  expect(response.status()).toBe(200);
}

test("saves private columns and sorting across reloads", async ({ page, context }) => {
  await signIn(context, "second");
  await reset(context);
  const token = crypto.randomUUID().slice(0, 8);
  for (const name of ["Alpha", "Beta", "Gamma"]) {
    await save(context, token + " " + name, crypto.randomUUID() + "@example.test");
  }
  try {
    await page.goto("/staff/contacts");
    await page.getByRole("button", { name: "List preferences" }).click();
    await page.getByLabel("Primary email", { exact: true }).uncheck();
    await page.getByLabel("Status", { exact: true }).uncheck();
    await page.getByLabel("Sort by").selectOption("name");
    await page.getByLabel("Sort direction").selectOption("desc");
    await page.getByRole("button", { name: "Save list preferences" }).click();
    await expect(page.getByRole("heading", { name: "Contacts" })).toBeVisible();
    await page.reload();
    const search = page.getByRole("searchbox");
    await search.fill(token);
    await search.press("Enter");
    const rows = page.getByRole("list", { name: "Contacts" }).getByRole("button");
    await expect(rows).toHaveCount(3);
    await expect(rows.nth(0)).toContainText("Gamma");
    await expect(rows.nth(1)).toContainText("Beta");
    await expect(rows.nth(2)).toContainText("Alpha");
    await expect(rows.first().locator(".tc-email")).toHaveCount(0);
    await signIn(context, "reader");
    await page.reload();
    await expect(page.getByRole("button", { name: "List preferences" })).toHaveCount(0);
  } finally {
    await signIn(context, "second");
    await reset(context);
  }
});

test("clears private preferences on a denied save", async ({ page, context }) => {
  await signIn(context, "second");
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "List preferences" }).click();
  await page.route("**/ops/tancrmUpdateContactListPreferences", (route) =>
    route.fulfill({ status: 403, body: "{}" }),
  );
  await page.getByRole("button", { name: "Save list preferences" }).click();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(page.getByLabel("Sort by")).toHaveCount(0);
});

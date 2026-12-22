import { expect, test } from "@playwright/test";
import { origin, save, signIn } from "./fixture.ts";

test("previews and confirms a contact merge", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const primary = "Primary " + token;
  const secondary = "Duplicate " + token;
  await save(context, primary, "primary-" + token + "@example.test");
  await save(context, secondary, "duplicate-" + token + "@example.test");
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(primary);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp(primary) }).click();
  await page.getByRole("button", { name: "Merge contact" }).click();
  await page.getByLabel("Find duplicate contact").fill(secondary);
  await page.getByRole("button", { name: "Search duplicates" }).click();
  await page.getByRole("button", { name: new RegExp(secondary) }).click();
  await expect(page.getByRole("heading", { name: "Review merge" })).toBeVisible();
  await expect(page.getByText(/consent stays with the source/)).toBeVisible();
  await page.getByRole("button", { name: "Confirm merge" }).click();
  await expect(page.getByRole("heading", { name: primary })).toBeVisible();
  await page.getByRole("button", { name: "Back to contacts" }).click();
  await expect(page.getByRole("list", { name: "Contacts" })).toBeVisible();
  await page.getByRole("searchbox").fill(secondary);
  await page.getByRole("searchbox").press("Enter");
  await expect(page.getByText("No matching contacts")).toBeVisible();
});

test("clears merge preview on denial", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const primary = "Private primary " + token;
  const secondary = "Private duplicate " + token;
  await save(context, primary, "p-" + token + "@example.test");
  await save(context, secondary, "s-" + token + "@example.test");
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(primary);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp(primary) }).click();
  await page.getByRole("button", { name: "Merge contact" }).click();
  await page.getByLabel("Find duplicate contact").fill(secondary);
  await page.getByRole("button", { name: "Search duplicates" }).click();
  await page.getByRole("button", { name: new RegExp(secondary) }).click();
  await expect(page.getByRole("heading", { name: "Review merge" })).toBeVisible();
  await page.route("**/ops/tancrmConfirmContactMerge", (route) =>
    route.fulfill({ status: 403, body: "{}" }),
  );
  await page.getByRole("button", { name: "Confirm merge" }).click();
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(page.getByText(secondary)).toHaveCount(0);
});

test("checks a receipt after an interrupted confirmation", async ({ page, context }) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const primary = "Recovery primary " + token;
  const secondary = "Recovery duplicate " + token;
  await save(context, primary, "p-" + token + "@example.test");
  await save(context, secondary, "s-" + token + "@example.test");
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(primary);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: new RegExp(primary) }).click();
  await page.getByRole("button", { name: "Merge contact" }).click();
  await page.getByLabel("Find duplicate contact").fill(secondary);
  await page.getByRole("button", { name: "Search duplicates" }).click();
  await page.getByRole("button", { name: new RegExp(secondary) }).click();
  await page.route("**/ops/tancrmConfirmContactMerge", async (route) => {
    await route.fetch({ headers: { ...route.request().headers(), origin } });
    await route.abort();
  });
  await page.getByRole("button", { name: "Confirm merge" }).click();
  await expect(page.getByRole("alert")).toContainText("uncertain");
  await page.getByRole("button", { name: "Check merge receipt" }).click();
  await expect(page.getByRole("heading", { name: primary })).toBeVisible();
});

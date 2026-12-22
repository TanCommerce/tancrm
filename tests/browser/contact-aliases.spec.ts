import { expect, test } from "@playwright/test";
import { signIn } from "./fixture.ts";

test("edits and searches aliases without retaining a removed address", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const alias = "alias-" + token + "@example.test";
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Add contact" }).press("Enter");
  await page.getByLabel("Name", { exact: true }).fill("Alias " + token);
  await page.getByLabel("Primary email").fill("primary-" + token + "@example.test");
  await page.getByLabel("Email aliases, one per line").fill(alias);
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByText(alias, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to contacts" }).press("Enter");
  await page.getByRole("searchbox").fill(alias);
  await page.getByRole("button", { name: "Search", exact: true }).press("Enter");
  await page.getByRole("button", { name: new RegExp("Alias " + token) }).press("Enter");
  await page.getByRole("button", { name: "Edit contact" }).press("Enter");
  await page.getByLabel("Email aliases, one per line").fill("");
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByText(alias, { exact: true })).toHaveCount(0);
});

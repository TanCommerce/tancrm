import { expect, test } from "@playwright/test";
import { signIn } from "./fixture.ts";

test("creates and edits a named contact without an email when enabled", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const name = "Email-free " + crypto.randomUUID().slice(0, 8);
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Add contact" }).click();
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await expect(page.getByText("No primary email")).toBeVisible();
  await page.getByRole("button", { name: "Edit contact" }).click();
  const email = crypto.randomUUID() + "@example.test";
  await page.getByLabel("Primary email").fill(email);
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByText(email)).toBeVisible();
  await page.getByRole("button", { name: "Edit contact" }).click();
  await page.getByLabel("Primary email").fill("");
  await page.getByRole("button", { name: "Save contact" }).click();
  await expect(page.getByText("No primary email")).toBeVisible();
});

import { expect, test } from "@playwright/test";
import { signIn } from "./fixture.ts";

test("confirms deletion and permits a new contact with the former email", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const token = crypto.randomUUID().slice(0, 8);
  const email = token + "@example.test";
  const name = "Delete " + info.project.name + " " + token;
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Add contact" }).press("Enter");
  await page.getByLabel("Name", { exact: true }).fill(name);
  await page.getByLabel("Primary email").fill(email);
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByRole("heading", { name })).toBeVisible();
  await page.getByRole("button", { name: "Delete contact" }).press("Enter");
  const dialog = page.getByRole("alertdialog", { name: "Delete contact" });
  await expect(dialog).toBeVisible();
  await expect(page.getByRole("button", { name: "Cancel deletion" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Delete contact" })).toBeFocused();
  await page.getByRole("button", { name: "Delete contact" }).press("Enter");
  await dialog.getByRole("button", { name: "Confirm deletion" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Contacts" })).toBeVisible();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("button", { name: "Search", exact: true }).press("Enter");
  await expect(page.getByRole("button", { name })).toHaveCount(0);
  await page.getByRole("button", { name: "Add contact" }).press("Enter");
  await page.getByLabel("Name", { exact: true }).fill("Replacement " + token);
  await page.getByLabel("Primary email").fill(email);
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Replacement " + token })).toBeVisible();
});

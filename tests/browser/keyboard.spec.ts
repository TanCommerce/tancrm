import { test, expect } from "@playwright/test";
import { checkPrivacy, signIn } from "./fixture.ts";

test("uses Tab, typing and Enter to create, edit and find a contact", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  await page.goto("/staff/contacts");
  const name = "Linden " + info.project.name;
  const email = "linden-" + info.project.name + "@example.test";
  const key = (value: string) => page.keyboard.press(value);
  const add = page.getByRole("button", { name: "Add contact" });
  await expect(add).toBeVisible();
  // Reach the first CRM control from the page, without pointer input.
  for (let i = 0; i < 25 && !(await add.evaluate((el) => el === document.activeElement)); i++) {
    await key("Tab");
  }
  await expect(add).toBeFocused();
  await expect(add).toHaveCSS("outline-style", "solid");
  await key("Enter");
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await page.keyboard.type(name);
  await key("Tab");
  await page.keyboard.type(email);
  await key("Tab");
  await expect(page.getByLabel("Status", { exact: true })).toBeFocused();
  await key("Tab");
  const submit = page.getByRole("button", { name: "Save contact" });
  await expect(page.getByLabel("Address line 1", { exact: true })).toBeFocused();
  for (let i = 0; i < 400 && !(await submit.evaluate((el) => el === document.activeElement)); i++) {
    await key("Tab");
  }
  await expect(submit).toBeFocused();
  await key("Enter");
  const title = page.getByRole("heading", { name });
  await expect(title).toBeFocused();
  await key("Tab");
  await expect(page.getByRole("button", { name: "Edit contact" })).toBeFocused();
  await key("Enter");
  await expect(page.getByLabel("Name", { exact: true })).toBeFocused();
  await key("Tab");
  await key("Tab");
  await key("c");
  await key("Tab");
  await expect(page.getByLabel("Address line 1", { exact: true })).toBeFocused();
  for (let i = 0; i < 400 && !(await submit.evaluate((el) => el === document.activeElement)); i++) {
    await key("Tab");
  }
  await key("Enter");
  await expect(title).toBeFocused();
  await expect(page.getByText("Customer", { exact: true })).toBeVisible();
  await key("Shift+Tab");
  await expect(page.getByRole("button", { name: "Back to contacts" })).toBeFocused();
  await key("Enter");
  await expect(add).toBeVisible();
  const search = page.getByRole("searchbox");
  for (let i = 0; i < 25 && !(await search.evaluate((el) => el === document.activeElement)); i++) {
    await key("Tab");
  }
  await expect(search).toBeFocused();
  await page.keyboard.type(email);
  await key("Enter");
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(1);
  await expect(page.getByText(name)).toBeVisible();
  await checkPrivacy(page, [email, name]);
});

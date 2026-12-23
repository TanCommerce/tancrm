import { expect, test } from "@playwright/test";
import { checkPrivacy, save, signIn } from "./fixture.ts";

test("a writer can cancel, correct invalid input and create one lead with the keyboard", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-new@example.test";
  await page.goto("/staff/contacts");
  const add = page.getByRole("button", { name: "Add contact" });
  await add.press("Enter");
  const name = page.getByLabel("Name", { exact: true });
  const address = page.getByLabel("Primary email");
  await expect(name).toBeFocused();
  await name.fill("Discard me");
  await page.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(add).toBeFocused();
  await add.press("Enter");
  await expect(name).toHaveValue("");
  const submit = page.getByRole("button", { name: "Save contact" });
  await address.fill("not-an-address");
  await submit.press("Enter");
  await expect(name).toBeFocused();
  await expect(name).toHaveAttribute("aria-invalid", "true");
  await expect(address).toHaveAttribute("aria-invalid", "true");
  await name.fill("River Grove");
  await expect(address).toHaveValue("not-an-address");
  await address.fill(email.toUpperCase());
  await checkPrivacy(page, [email, email.toUpperCase(), "River Grove"]);
  await expect(page.getByLabel("Status", { exact: true })).toHaveValue("lead");
  let count = 0;
  page.on("request", (r) => {
    if (r.url().endsWith("/tancrmCreateContact")) {
      count++;
    }
  });
  await submit.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "River Grove" })).toBeFocused();
  await expect(page.getByText(email)).toBeVisible();
  await expect(page.getByText("Lead", { exact: true })).toBeVisible();
  expect(count).toBe(1);
  await checkPrivacy(page, [email, "River Grove"]);
});

test("a duplicate preserves the draft and permits correction to a new customer", async ({
  page,
  context,
}, info) => {
  await signIn(context, "writer");
  const email = info.project.name + "-duplicate@example.test";
  await save(context, "Original owner", email);
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Add contact" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Another person");
  const address = page.getByLabel("Primary email");
  await address.fill(email.toUpperCase());
  await page.getByLabel("Status", { exact: true }).selectOption("customer");
  const submit = page.getByRole("button", { name: "Save contact" });
  await submit.click();
  await expect(page.getByRole("alert")).toContainText("already");
  await expect(address).toBeFocused();
  await expect(page.getByLabel("Name", { exact: true })).toHaveValue("Another person");
  await address.fill("other-" + email);
  await submit.click();
  await expect(page.getByText("Customer", { exact: true })).toBeVisible();
});

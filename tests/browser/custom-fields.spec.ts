import { expect, test } from "@playwright/test";
import { signIn } from "./fixture.ts";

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

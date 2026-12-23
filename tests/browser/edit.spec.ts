import { expect, test } from "@playwright/test";
import { checkPrivacy, openEditor, save, signIn } from "./fixture.ts";

test("two sessions resolve a stale edit before correcting details and converting a lead", async ({
  page,
  context,
  browser,
}, info) => {
  const email = info.project.name + "-shared@example.test";
  await signIn(context, "writer");
  await save(context, "Initial", email);
  await save(context, "Another", "taken-" + info.project.name + "@example.test");
  await openEditor(page, email);
  const other = await browser.newContext({
    baseURL: info.project.use.baseURL,
    viewport: page.viewportSize(),
  });
  try {
    await signIn(other, "second");
    const colleague = await other.newPage();
    await openEditor(colleague, email);
    await colleague.getByLabel("Name", { exact: true }).fill("Winning version");
    await colleague.getByRole("button", { name: "Save contact" }).press("Enter");
    await expect(colleague.getByRole("heading", { name: "Winning version" })).toBeVisible();
  } finally {
    await other.close();
  }
  const name = page.getByLabel("Name", { exact: true });
  const submit = page.getByRole("button", { name: "Save contact" });
  const edit = page.getByRole("button", { name: "Edit contact" });
  await name.fill("Stale input");
  await submit.press("Enter");
  await expect(page.getByRole("alert")).toContainText("changed");
  await expect(name).toHaveValue("Stale input");
  await expect(submit).toBeDisabled();
  await checkPrivacy(page, [email, "Stale input"]);
  await page.getByRole("button", { name: "Reload current contact" }).press("Enter");
  await expect(page.getByRole("heading", { name: "Winning version" })).toBeFocused();
  await edit.press("Enter");
  await page.getByRole("button", { name: "Cancel" }).press("Enter");
  await expect(edit).toBeFocused();
  await edit.press("Enter");
  const address = page.getByLabel("Primary email");
  await address.fill("taken-" + info.project.name + "@example.test");
  await submit.press("Enter");
  await expect(page.getByRole("alert")).toContainText("already");
  await address.fill(email);
  await name.fill("Reconciled");
  await page.getByLabel("Status", { exact: true }).press("c");
  await expect(page.getByLabel("Status", { exact: true })).toHaveValue("customer");
  await submit.press("Enter");
  await expect(page.getByText("Customer", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Back to contacts" }).press("Enter");
  await expect(page.getByText("Reconciled")).toBeVisible();
  await page.getByLabel("Filter by status").selectOption("lead");
  await expect(page.getByText("No matching contacts")).toBeVisible();
});

test("moving the only lead on page two returns to page one", async ({ page, context }, info) => {
  await signIn(context, "writer");
  const term = info.project.name + "-last-page";
  for (let i = 0; i < 26; i++) {
    await save(context, term + " " + i, term + i + "@example.test");
  }
  await page.goto("/staff/contacts");
  await page.getByRole("searchbox").fill(term);
  await page.getByLabel("Filter by status").selectOption("lead");
  await page.getByRole("button", { name: "Next" }).press("Enter");
  await page.getByRole("list", { name: "Contacts" }).getByRole("button").press("Enter");
  await page.getByRole("button", { name: "Edit contact" }).press("Enter");
  await page.getByLabel("Status", { exact: true }).selectOption("customer");
  await page.getByRole("button", { name: "Save contact" }).press("Enter");
  await page.getByRole("button", { name: "Back to contacts" }).press("Enter");
  await expect(page.getByText("Page 1", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Next" })).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Contacts" }).getByRole("button")).toHaveCount(25);
});

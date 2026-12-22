import { expect, test } from "@playwright/test";
import { origin, signIn } from "./fixture.ts";

test("changes contact defaults and restores them after the staff workflow", async ({
  page,
  context,
}, testInfo) => {
  await signIn(context, "writer");
  const read = async () => {
    const response = await context.request.post(
      origin + "/api/cms/v1/ops/tancrmGetStatusSettings",
      {
        headers: { origin },
        data: {},
      },
    );
    expect(response.status()).toBe(200);
    return (await response.json()).result;
  };
  const original = await read();
  try {
    await page.goto("/staff/contacts");
    await page.getByRole("button", { name: "Status settings" }).press("Enter");
    await page.getByLabel("Default contact status").selectOption("customer");
    await page.getByRole("button", { name: "Save status settings" }).press("Enter");
    await expect(page.getByText("Status settings saved.")).toBeVisible();
    await page.getByRole("button", { name: "Back to contacts" }).press("Enter");
    await page.getByRole("button", { name: "Add contact" }).press("Enter");
    await expect(page.getByLabel("Status", { exact: true })).toHaveValue("customer");
    await page.getByLabel("Name", { exact: true }).fill("Status default person");
    await page
      .getByLabel("Primary email")
      .fill(`status-default-${testInfo.project.name}@example.test`);
    await page.getByRole("button", { name: "Save contact" }).press("Enter");
    await expect(page.getByRole("heading", { name: "Status default person" })).toBeVisible();
  } finally {
    const current = await read();
    const reset = await context.request.post(
      origin + "/api/cms/v1/ops/tancrmUpdateStatusSettings",
      {
        headers: { origin },
        data: { ...original, revision: current.revision },
      },
    );
    expect(reset.status()).toBe(200);
  }
});

test("clears status settings when write access is revoked", async ({ page, context }) => {
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await expect(page.getByRole("button", { name: "Status settings" })).toHaveCount(0);
  await signIn(context, "writer");
  await page.reload();
  await page.getByRole("button", { name: "Status settings" }).press("Enter");
  await expect(page.getByLabel("Default contact status")).toBeVisible();
  await signIn(context, "submitter");
  await page.getByRole("button", { name: "Save status settings" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(page.getByRole("region", { name: "Contact status settings" })).toHaveCount(0);
});

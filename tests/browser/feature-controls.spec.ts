import { expect, test } from "@playwright/test";
import { origin, save, signIn } from "./fixture.ts";

test("toggles companies independently and restores the existing directory", async ({
  page,
  context,
}, testInfo) => {
  const email = `feature-person-${testInfo.project.name}@example.test`;
  await signIn(context, "writer");
  await save(context, "Feature Person", email);
  await page.goto("/staff/contacts");
  await page.getByRole("button", { name: "Feature controls" }).press("Enter");
  await expect(page.getByText("givewp", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Disable b2bmode" }).press("Enter");
  await expect(page.getByRole("button", { name: "Enable b2bmode" })).toBeVisible();
  try {
    await page.getByRole("button", { name: "Back to contacts" }).press("Enter");
    await page.getByRole("searchbox").fill(email);
    await page.getByRole("searchbox").press("Enter");
    await page.getByRole("button", { name: /Feature Person/ }).press("Enter");
    await expect(page.getByRole("heading", { name: "Feature Person" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Company relationships" })).toHaveCount(0);
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrmSearchCompanies", {
      headers: { origin },
      data: {},
    });
    expect(response.status()).toBe(403);
  } finally {
    const read = await context.request.post(origin + "/api/cms/v1/ops/tancrmGetFeatureControls", {
      headers: { origin },
      data: {},
    });
    const controls = (await read.json()).result;
    if (!controls.features.find((f: { key: string }) => f.key === "b2bmode").enabled) {
      const reset = await context.request.post(
        origin + "/api/cms/v1/ops/tancrmUpdateFeatureControls",
        {
          headers: { origin },
          data: { key: "b2bmode", enabled: true, revision: controls.revision },
        },
      );
      expect(reset.status()).toBe(200);
    }
  }
  await page.reload();
  await page.getByRole("searchbox").fill(email);
  await page.getByRole("searchbox").press("Enter");
  await page.getByRole("button", { name: /Feature Person/ }).press("Enter");
  await expect(page.getByRole("region", { name: "Company relationships" })).toBeVisible();
});

test("hides feature controls from readers and clears settings on denial", async ({
  page,
  context,
}) => {
  await signIn(context, "reader");
  await page.goto("/staff/contacts");
  await expect(page.getByRole("button", { name: "Feature controls" })).toHaveCount(0);
  await signIn(context, "writer");
  await page.reload();
  await page.getByRole("button", { name: "Feature controls" }).press("Enter");
  await expect(page.getByRole("button", { name: "Disable b2bmode" })).toBeVisible();
  await signIn(context, "submitter");
  await page.getByRole("button", { name: "Disable b2bmode" }).press("Enter");
  await expect(page.getByRole("alert")).toContainText("Access denied");
  await expect(page.getByRole("region", { name: "Bundled feature controls" })).toHaveCount(0);
});

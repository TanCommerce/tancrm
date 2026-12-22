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

test("hides disabled task and proposal workflows while other controls remain available", async ({
  page,
  context,
}) => {
  await signIn(context, "writer");
  const op = async (name: string, data: object) => {
    const response = await context.request.post(origin + "/api/cms/v1/ops/tancrm" + name, {
      headers: { origin },
      data,
    });
    expect(response.status()).toBe(200);
    return (await response.json()).result;
  };
  const set = async (key: string, enabled: boolean) => {
    const current = await op("GetFeatureControls", {});
    await op("UpdateFeatureControls", { key, enabled, revision: current.revision });
  };
  const email = "gate-" + crypto.randomUUID() + "@example.test";
  await save(context, "Feature gate contact", email);
  const open = async () => {
    await page.goto("/staff/contacts");
    await page.getByRole("searchbox").fill(email);
    await page.getByRole("searchbox").press("Enter");
    await page.getByRole("button", { name: /Feature gate contact/ }).press("Enter");
  };
  await open();
  await expect(page.getByRole("region", { name: "Work tasks" })).toBeVisible();
  await set("cal", false);
  try {
    await set("quotebuilder", false);
    await page.goto("/staff/contacts");
    await expect(page.getByRole("button", { name: "Feature controls" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Proposal templates" })).toHaveCount(0);
    await open();
    await expect(page.getByRole("heading", { name: "Feature gate contact" })).toBeVisible();
    await expect(page.getByRole("region", { name: "Work tasks" })).toHaveCount(0);
    const denied = await context.request.post(origin + "/api/cms/v1/ops/tancrmListWorkTasks", {
      headers: { origin },
      data: { from: "2026-01-01T00:00:00Z", to: "2026-02-01T00:00:00Z" },
    });
    expect(denied.status()).toBe(403);
  } finally {
    await set("cal", true);
    await set("quotebuilder", true);
  }
});

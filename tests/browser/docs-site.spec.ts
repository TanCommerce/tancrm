import { expect, test } from "@playwright/test";

test("serves the prerendered guide, screenshot and interactive copy control", async ({
  page,
  context,
}) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("http://127.0.0.1:4180");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Customer workflows");
  await page.getByRole("link", { name: "Read the documentation" }).click();
  await expect(page).toHaveURL(/#getting-started$/);
  await page.getByRole("button", { name: "Copy" }).first().click();
  await expect(page.getByRole("button", { name: "Copied" }).first()).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(
    "npm create @tancrm@0.1.1 my-crm",
  );
  const screenshot = page.getByRole("img", {
    name: /contact directory with three synthetic contacts/i,
  });
  await screenshot.scrollIntoViewIfNeeded();
  await expect
    .poll(() => screenshot.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBe(1280);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    await page.evaluate(() => window.innerWidth),
  );
  const open = page.getByRole("link", { name: "Open the full contact directory screenshot" });
  await open.click();
  await expect(page.getByRole("dialog", { name: "Contact directory screenshot" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Contact directory screenshot" })).toHaveCount(0);
  await expect(open).toBeFocused();
});
